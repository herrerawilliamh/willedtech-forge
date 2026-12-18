/* global fetch, setTimeout */
// Prueba de salud para el paso NODE20: archivo aparte porque PowerShell 5.1 rompe las comillas al pasar código a docker.
// Reintenta hasta 60 s: con el repo montado desde Windows, cargar dist/ en el contenedor tarda ~16 s.
for (let i = 0; i < 60; i++) {
  const r = await fetch('http://127.0.0.1:8620/api/health', { headers: { host: 'localhost:8620' } }).catch(() => null);
  if (r?.ok) process.exit(0);
  await new Promise((res) => setTimeout(res, 1000));
}
process.exit(1);
