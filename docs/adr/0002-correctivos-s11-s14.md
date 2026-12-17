# ADR 0002 · Correctivos de seguridad S11–S14 (dictamen de Auditor - Sol)

- **Estado:** aceptado (L1)

| Id | Riesgo | Correctivo | Prueba de aceptación |
|----|--------|------------|----------------------|
| S11 | Funciones `SECURITY DEFINER` usables para escalar privilegios. | El dueño es `forge_definer` (NOLOGIN), con `search_path` fijo y nombres cualificados. Se revoca `EXECUTE` a PUBLIC y se concede solo a `forge_app`. | `tests/rls.test.ts`: forge_app no puede saltarse RLS y la función valida la sesión. |
| S12 | Condición de carrera en la cuota de recursos y en las versiones. | Advisory lock por tenant dentro de la transacción y restricción única `(resource_id, n)`. Una versión publicada no se puede editar (P0409 → 409). | `tests/rls.test.ts` y `tests/api.test.ts`. La prueba con dos conexiones reales (`tests/concurrency.pg.test.ts`) necesita `FORGE_TEST_DATABASE_URL`: NO_VERIFICADO sin PostgreSQL. |
| S13 | Fuga entre tenants y CSRF. | RLS con `forge.app_tenant()` por transacción (`SET LOCAL`), 404 uniforme fuera del tenant y `Origin` exacto en todas las mutaciones. | `tests/api.test.ts`. |
| S14 | PNG malicioso subido por el cliente. | Validador estricto: firma, CRC de cada chunk, IHDR primero con lado ≤ 4096, lista cerrada de chunks, sin entrelazado, IDAT contiguos, nada después de IEND, inflate acotado con tamaño exacto y archivo ≤ 2 MB. Se sirve con `CSP default-src 'none'; sandbox`, `nosniff` y CORP. | `tests/png.test.ts` (10 casos). |
