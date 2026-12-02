# Vademécum de mostrador · cómo actualizarlo

Página interna: https://misiomis.github.io/red-farmako/vademecum/
No está enlazada desde la tienda ni se indexa en buscadores. Para tenerla a mano,
guardala en la pantalla de inicio del celular o en favoritos de la PC del mostrador.

## Cuando llega un vademécum nuevo de la Cámara de Tabaco (PDF)

Requiere Node 18 o superior. Desde esta carpeta (`tools/vademecum`):

```bash
npm install                                   # solo la primera vez
node extraer.mjs "C:\ruta\al\Vademecum_A4_doble.pdf"
```

El script reemplaza `data/vademecum.json` y muestra un control:
cantidad de hojas, bloques, filas por bloque, drogas vacías, primera y última fila.
Si detecta un salto de filas (una fila perdida) avisa con "ATENCIÓN".
Revisá que el total coincida con el del PDF y después publicá:

```bash
cd ../..
git add data/vademecum.json
git commit -m "Vademécum: lista actualizada"
git push
```

El formato esperado es el del PDF actual: hojas apaisadas con dos bloques
"Droga | Producto" y número de página "N / Total" al pie. Si la Cámara cambia el
diseño del PDF, hay que ajustar el script.

## Sumar el listado de otra obra social

1. Generá un JSON con el mismo formato en `data/` (por ejemplo `data/os-ejemplo.json`):
   `{ "fuente": "...", "generado": "AAAA-MM-DD", "total": N, "columnas": ["droga","producto"], "filas": [["droga","producto"], ...] }`
2. Agregá una línea en `LISTAS`, al principio de `vademecum/app.js`:
   `{ id: 'os-ejemplo', nombre: 'Nombre de la obra social', archivo: '../data/os-ejemplo.json' },`
3. Con dos o más listados aparece un selector arriba del buscador.
