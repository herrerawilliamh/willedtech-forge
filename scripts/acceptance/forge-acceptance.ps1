#Requires -Version 5.1
<#
.SYNOPSIS
  Aceptacion local de Forge L1 con PostgreSQL 17 REAL en contenedores temporales (F03/F05).

.DESCRIPTION
  Autocontenido y reproducible desde Windows (Docker Desktop). No instala nada en el host,
  no usa node_modules del host, no usa bases existentes y no publica puertos.
    1. Copia a una carpeta temporal SOLO los archivos versionados o nuevos no ignorados
       (git ls-files), incluido .env.example y excluidos .env*, claves, node_modules, dist.
    2. Red Docker --internal (sin salida), credenciales aleatorias, PGDATA en tmpfs, 0 puertos.
    3. PostgreSQL 17 + deploy/postgres/init/01-roles.sh (POSTGRES_INIT).
    4. Node 24: npm ci DENTRO de un volumen temporal (unico paso con salida a internet,
       sin acceso a la red de la base); typecheck, lint, build.
    5. migrate-cli como forge_owner dos veces (aplica 0001+0002, luego "up to date").
    6. Vitest completo con las pruebas de PostgreSQL real (tests/concurrency.pg.test.ts).
    7. docker compose config --quiet con valores aleatorios.
    8. Limpieza total (contenedores, red, volumen, carpeta temporal) aunque algo falle.
  Las contrasenas nunca se escriben en el registro (se sustituyen por ***).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\acceptance\forge-acceptance.ps1
#>
[CmdletBinding()]
param(
  # Vacío = la raíz del repositorio (se resuelve abajo: $PSScriptRoot puede llegar vacío al param()).
  [string]$Repo = '',
  [string]$NodeImage = 'node:24-bookworm-slim',
  [string]$PostgresImage = 'postgres:17'
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $Repo) { $Repo = (Resolve-Path (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..\..')).Path }

function New-Secret([int]$Bytes = 24) {
  $b = New-Object byte[] $Bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($b); $rng.Dispose()
  -join ($b | ForEach-Object { $_.ToString('x2') })
}

$id = New-Secret 4
$net = "forge-acc-net-$id"; $vol = "forge-acc-work-$id"; $pgName = "forge-acc-pg-$id"
$stage = Join-Path ([IO.Path]::GetTempPath()) "forge-acc-$id"
$log = Join-Path ([IO.Path]::GetTempPath()) "forge-acceptance-$id.log"
$secrets = @{
  POSTGRES_PASSWORD    = New-Secret
  FORGE_OWNER_PASSWORD = New-Secret
  FORGE_APP_PASSWORD   = New-Secret
  BETTER_AUTH_SECRET   = New-Secret 32
}
$ownerUrl = "postgres://forge_owner:$($secrets.FORGE_OWNER_PASSWORD)@postgres:5432/forge"
$appUrl = "postgres://forge_app:$($secrets.FORGE_APP_PASSWORD)@postgres:5432/forge"
$envVars = [ordered]@{
  POSTGRES_PASSWORD        = $secrets.POSTGRES_PASSWORD
  FORGE_OWNER_PASSWORD     = $secrets.FORGE_OWNER_PASSWORD
  FORGE_APP_PASSWORD       = $secrets.FORGE_APP_PASSWORD
  MIGRATION_DATABASE_URL   = $ownerUrl
  FORGE_TEST_OWNER_URL     = $ownerUrl
  FORGE_TEST_DATABASE_URL  = $appUrl
  FORGE_TEST_DISPOSABLE_DB = 'forge'
}

$R = [ordered]@{
  NODE_24 = 'NO_VERIFICADO'; NPM_CI = 'NO_VERIFICADO'; TYPECHECK = 'NO_VERIFICADO'; LINT = 'NO_VERIFICADO'; BUILD = 'NO_VERIFICADO'
  POSTGRES_INIT = 'NO_VERIFICADO'; PUBLISHED_PORTS_ZERO = 'NO_VERIFICADO'; NETWORK_INTERNAL = 'NO_VERIFICADO'
  MIGRATION_0001 = 'NO_VERIFICADO'; MIGRATION_0002 = 'NO_VERIFICADO'; MIGRATION_RERUN_NOOP = 'NO_VERIFICADO'
  MIGRATION_ATOMICITY = 'NO_VERIFICADO'; REAL_RLS_ISOLATION = 'NO_VERIFICADO'; REAL_S12_CONCURRENCY = 'NO_VERIFICADO'
  FINAL_ROLE_PRIVILEGES = 'NO_VERIFICADO'; VITEST_FULL = 'NO_VERIFICADO'; COMPOSE_CONFIG = 'NO_VERIFICADO'
}

function Protect([string]$Text) {
  foreach ($s in $secrets.Values) { $Text = $Text.Replace($s, '***') }
  $Text
}
function Write-Log([string]$Text) {
  $clean = Protect $Text
  Add-Content -LiteralPath $log -Value $clean -Encoding UTF8
  Write-Host $clean
}
# Ejecuta docker sin que PowerShell 5.1 convierta stderr en excepcion; devuelve codigo y salida.
function Invoke-Docker([string[]]$DockerArgs) {
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { $out = & docker @DockerArgs 2>&1 | Out-String; $code = $LASTEXITCODE }
  finally { $ErrorActionPreference = $prev }
  [pscustomobject]@{ Code = $code; Out = $out.Trim() }
}
function Step([string]$Name, [string[]]$DockerArgs) {
  Write-Log "== $Name"
  $r = Invoke-Docker $DockerArgs
  Write-Log $r.Out
  Write-Log "== $Name exit=$($r.Code)"
  $r
}
function Set-Flag([string]$Key, [bool]$Ok) { $R[$Key] = $(if ($Ok) { 'PASS' } else { 'FAIL' }) }
$nodeBase = @('run', '--rm', '-v', "${vol}:/work", '-w', '/work', '--security-opt', 'no-new-privileges:true')

try {
  New-Item -ItemType File -Path $log -Force | Out-Null
  Write-Log "Forge acceptance $id  repo=$Repo  node=$NodeImage  postgres=$PostgresImage"
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'docker CLI not found (no se instala nada: instalar Docker Desktop manualmente)' }
  if ((Invoke-Docker @('info', '--format', '{{.ServerVersion}}')).Code -ne 0) { throw 'Docker daemon not reachable' }

  # 1. Contexto minimo: archivos versionados o nuevos no ignorados; nunca secretos ni artefactos.
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  $files = & git -C $Repo -c core.quotepath=off ls-files -c -o --exclude-standard
  $gitCode = $LASTEXITCODE; $ErrorActionPreference = $prev
  if ($gitCode -ne 0) { throw 'git ls-files failed' }
  $deny = '(^|/)(node_modules|dist|data|coverage|graphify-out|\.agent_context|\.git)/|\.(pem|key|p12|pfx|log)$'
  $copied = 0
  foreach ($f in ($files | Sort-Object -Unique)) {
    if ($f -match $deny) { continue }
    if ($f -match '(^|/)\.env' -and $f -ne '.env.example') { continue }
    $src = Join-Path $Repo $f
    if (-not (Test-Path -LiteralPath $src -PathType Leaf)) { continue }
    $dst = Join-Path $stage $f
    New-Item -ItemType Directory -Path (Split-Path $dst) -Force | Out-Null
    Copy-Item -LiteralPath $src -Destination $dst
    $copied++
  }
  if (-not (Test-Path -LiteralPath (Join-Path $stage '.env.example'))) { throw '.env.example missing from acceptance context' }
  $leaked = Get-ChildItem -LiteralPath $stage -Recurse -Force -File | Where-Object { $_.Name -like '.env*' -and $_.Name -ne '.env.example' }
  if ($leaked) { throw 'secret env file in acceptance context' }
  Write-Log "context: $copied files (incl. .env.example, sin .env reales ni node_modules)"

  # 2. Red interna sin salida, volumen de trabajo y copia del contexto.
  if ((Step 'network' @('network', 'create', '--internal', $net)).Code -ne 0) { throw 'network create failed' }
  $internal = (Invoke-Docker @('network', 'inspect', '-f', '{{.Internal}}', $net)).Out
  Set-Flag 'NETWORK_INTERNAL' ($internal -eq 'true')
  if ((Step 'volume' @('volume', 'create', $vol)).Code -ne 0) { throw 'volume create failed' }
  $helper = "forge-acc-copy-$id"
  if ((Invoke-Docker @('create', '--name', $helper, '-v', "${vol}:/work", $NodeImage, 'true')).Code -ne 0) { throw "cannot create helper from $NodeImage" }
  try { if ((Step 'copy' @('cp', (Join-Path $stage '.'), "${helper}:/work")).Code -ne 0) { throw 'docker cp failed' } }
  finally { Invoke-Docker @('rm', '-f', $helper) | Out-Null }

  # 3. PostgreSQL 17 real: credenciales aleatorias, PGDATA en tmpfs, sin puertos publicados.
  foreach ($k in $envVars.Keys) { Set-Item -Path "Env:$k" -Value $envVars[$k] }
  $pgArgs = @('run', '-d', '--name', $pgName, '--network', $net, '--network-alias', 'postgres',
    '-e', 'POSTGRES_USER=forge_admin', '-e', 'POSTGRES_DB=forge', '-e', 'POSTGRES_PASSWORD',
    '-e', 'FORGE_OWNER_PASSWORD', '-e', 'FORGE_APP_PASSWORD', '--tmpfs', '/var/lib/postgresql/data',
    '-v', "$(Join-Path $stage 'deploy\postgres\init'):/docker-entrypoint-initdb.d:ro",
    '--security-opt', 'no-new-privileges:true', $PostgresImage)
  if ((Step 'postgres start' $pgArgs).Code -ne 0) { throw 'postgres start failed' }
  $ready = $false
  for ($i = 0; $i -lt 90 -and -not $ready; $i++) {
    Start-Sleep -Seconds 2
    if ((Invoke-Docker @('inspect', '-f', '{{.State.Running}}', $pgName)).Out -ne 'true') { break }
    $ready = (Invoke-Docker @('exec', $pgName, 'pg_isready', '-h', '127.0.0.1', '-U', 'forge_admin', '-d', 'forge')).Code -eq 0
  }
  Write-Log (Invoke-Docker @('logs', '--tail', '40', $pgName)).Out
  $roles = (Invoke-Docker @('exec', $pgName, 'psql', '-U', 'forge_admin', '-d', 'forge', '-At', '-c',
      "SELECT rolname || ' login=' || rolcanlogin || ' bypassrls=' || rolbypassrls || ' super=' || rolsuper FROM pg_roles WHERE rolname LIKE 'forge\_%' ORDER BY 1")).Out
  Write-Log "roles:`n$roles"
  # forge_admin (superusuario de la imagen) + los 5 de 01-roles.sh: owner, app, public, definer, blob_gc.
  $expected = 'forge_admin', 'forge_app', 'forge_blob_gc', 'forge_definer', 'forge_owner', 'forge_public'
  $found = @(($roles -split "`n") | Where-Object { $_ -match '^forge_' } | ForEach-Object { ($_ -split ' ')[0] } | Sort-Object)
  Set-Flag 'POSTGRES_INIT' ($ready -and (($found -join ',') -eq ($expected -join ',')))
  $ports = (Invoke-Docker @('port', $pgName)).Out
  Set-Flag 'PUBLISHED_PORTS_ZERO' ([string]::IsNullOrWhiteSpace($ports))
  Write-Log "server: $((Invoke-Docker @('exec', $pgName, 'postgres', '--version')).Out)"
  if (-not $ready) { throw 'POSTGRES_INIT failed' }

  # 4. Node 24: dependencias solo dentro del volumen temporal (red por defecto, sin acceso a la base).
  $v = Step 'node version' ($nodeBase + @($NodeImage, 'sh', '-c', 'node --version && npm --version'))
  Set-Flag 'NODE_24' ($v.Code -eq 0 -and $v.Out -match '^v24\.')
  Set-Flag 'NPM_CI' ((Step 'npm ci' ($nodeBase + @($NodeImage, 'npm', 'ci', '--no-audit', '--no-fund'))).Code -eq 0)
  if ($R.NPM_CI -ne 'PASS') { throw 'npm ci failed' }
  $onNet = $nodeBase + @('--network', $net)
  Set-Flag 'TYPECHECK' ((Step 'typecheck' ($onNet + @($NodeImage, 'npm', 'run', 'typecheck'))).Code -eq 0)
  Set-Flag 'LINT' ((Step 'lint' ($onNet + @($NodeImage, 'npm', 'run', 'lint'))).Code -eq 0)
  Set-Flag 'BUILD' ((Step 'build' ($onNet + @($NodeImage, 'npm', 'run', 'build'))).Code -eq 0)

  # 5. Ejecutor propio de Forge como forge_owner, dos veces.
  $mig = $onNet + @('-e', 'MIGRATION_DATABASE_URL', $NodeImage, 'node', 'dist/server/server/db/migrate-cli.js')
  $m1 = Step 'migrate #1' $mig
  $m2 = Step 'migrate #2' $mig
  $reg = (Invoke-Docker @('exec', $pgName, 'psql', '-U', 'forge_admin', '-d', 'forge', '-At', '-c',
      "SELECT string_agg(name || ':' || pg_get_userbyid(c.relowner), ',' ORDER BY name) FROM public.forge_migrations, pg_class c WHERE c.oid = 'public.forge_migrations'::regclass")).Out
  Write-Log "registry: $reg"
  Set-Flag 'MIGRATION_0001' ($m1.Code -eq 0 -and $reg -match '0001_init\.sql:forge_owner')
  Set-Flag 'MIGRATION_0002' ($m1.Code -eq 0 -and $reg -match '0002_blob_gc\.sql:forge_owner')
  Set-Flag 'MIGRATION_RERUN_NOOP' ($m2.Code -eq 0 -and $m2.Out -match 'up to date')

  # 6. Vitest completo (PGlite + PostgreSQL real) con informe JSON.
  $vt = Step 'vitest' ($onNet + @('-e', 'FORGE_TEST_DATABASE_URL', '-e', 'FORGE_TEST_OWNER_URL', '-e', 'FORGE_TEST_DISPOSABLE_DB',
      $NodeImage, 'npx', 'vitest', 'run', '--reporter=default', '--reporter=json', '--outputFile.json=/work/vitest.json'))
  $json = (Invoke-Docker ($nodeBase + @($NodeImage, 'cat', '/work/vitest.json'))).Out | ConvertFrom-Json
  $tests = @($json.testResults | ForEach-Object { $_.assertionResults })
  Write-Log "vitest: passed=$($json.numPassedTests) failed=$($json.numFailedTests) skipped=$($json.numPendingTests) total=$($json.numTotalTests)"
  Set-Flag 'VITEST_FULL' ($vt.Code -eq 0 -and $json.numFailedTests -eq 0 -and $json.numPendingTests -eq 0)
  function All-Passed([string[]]$Patterns) {
    foreach ($p in $Patterns) {
      $m = @($tests | Where-Object { $_.fullName -like "*$p*" })
      if ($m.Count -eq 0 -or @($m | Where-Object { $_.status -ne 'passed' }).Count -gt 0) { return $false }
    }
    $true
  }
  Set-Flag 'REAL_S12_CONCURRENCY' (All-Passed @('S12: revocaci'))
  Set-Flag 'REAL_RLS_ISOLATION' (All-Passed @('aislamiento entre organizaciones', 'sin contexto residual', 'publicaci*n revocada'))
  Set-Flag 'FINAL_ROLE_PRIVILEGES' (All-Passed @('privilegios finales exactos (cat', 'forge_app (login real)', 'los privilegios finales son exactos'))
  Set-Flag 'MIGRATION_ATOMICITY' (All-Passed @('migradores concurrentes', 'no deja cambios ni registro', 'rechaza control de transacci'))

  # 7. Compose: solo validacion (--quiet: nunca imprime secretos resueltos).
  $compose = @{
    POSTGRES_USER = 'forge_admin'; DATABASE_URL = $appUrl; BETTER_AUTH_SECRET = $secrets.BETTER_AUTH_SECRET
    FORGE_DEPLOY_ENV = 'local'; APP_ORIGIN = 'https://forge.willedtech.test'; RUN_ORIGIN = 'https://forge-run.willedtech.test'
  }
  foreach ($k in $compose.Keys) { Set-Item -Path "Env:$k" -Value $compose[$k] }
  Set-Flag 'COMPOSE_CONFIG' ((Step 'compose config' @('compose', '-f', (Join-Path $Repo 'deploy\compose.yaml'), 'config', '--quiet')).Code -eq 0)
}
catch {
  Write-Log "ERROR: $($_.Exception.Message)"
}
finally {
  Invoke-Docker @('rm', '-f', '-v', $pgName) | Out-Null
  Invoke-Docker @('network', 'rm', $net) | Out-Null
  Invoke-Docker @('volume', 'rm', '-f', $vol) | Out-Null
  if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
  foreach ($k in @($envVars.Keys) + @('POSTGRES_USER', 'DATABASE_URL', 'BETTER_AUTH_SECRET', 'FORGE_DEPLOY_ENV', 'APP_ORIGIN', 'RUN_ORIGIN')) {
    Remove-Item -Path "Env:$k" -ErrorAction SilentlyContinue
  }
  $left = (Invoke-Docker @('ps', '-a', '-q', '--filter', "name=$id")).Out
  $leftNet = (Invoke-Docker @('network', 'ls', '-q', '--filter', "name=$net")).Out
  $leftVol = (Invoke-Docker @('volume', 'ls', '-q', '--filter', "name=$vol")).Out
  Write-Log "cleanup: containers=[$left] network=[$leftNet] volume=[$leftVol] stage_exists=$(Test-Path -LiteralPath $stage)"
  Write-Log '== RESULTADOS'
  foreach ($k in $R.Keys) { Write-Log ("{0}={1}" -f $k, $R[$k]) }
  Write-Log "POSTGRES_REAL_VERIFIED=$(if (@($R.Values | Where-Object { $_ -ne 'PASS' }).Count -eq 0) { 'YES' } else { 'NO' })"
  Write-Log "log: $log"
}
if (@($R.Values | Where-Object { $_ -ne 'PASS' }).Count -gt 0) { exit 1 }
exit 0
