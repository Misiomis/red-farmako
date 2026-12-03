# Vademécum por obra social · cómo actualizarlo

Enlace directo (para guardar en el mostrador): https://misiomis.github.io/red-farmako/#vademecum
También se llega desde la tienda: menú ☰ → Vademécum. La dirección vieja `/vademecum/`
redirige sola a la nueva.

Cada obra social tiene su propio archivo y se actualiza por separado:

| Obra social      | Archivo                              |
|------------------|--------------------------------------|
| Cámara de Tabaco | `data/vademecum-camara-tabaco.json`  |
| APTM             | `data/vademecum-aptm.json`           |

Formato de cada archivo:
`{ "fuente": "...", "generado": "AAAA-MM-DD", "total": N, "columnas": ["droga","producto","presentacion"], "filas": [["droga","producto","presentación"], ...] }`
Si el archivo tiene `"pendiente": true` o no tiene filas, la pestaña muestra
"Listado de <obra social> pendiente de carga".

## Cuando llega un vademécum nuevo de la Cámara de Tabaco (PDF)

Requiere Node 18 o superior. Desde esta carpeta (`tools/vademecum`):

```bash
npm install                                   # solo la primera vez
node extraer.mjs "C:\ruta\al\Vademecum_A4_doble.pdf"
```

El script reemplaza `data/vademecum-camara-tabaco.json` y muestra un control:
hojas, bloques, filas por bloque, textos en dos líneas unidos, vacíos, primera y última fila.
Si detecta un salto raro entre filas (una fila perdida) avisa con "ATENCIÓN".
Revisá que el total coincida con el del PDF y después publicá:

```bash
cd ../..
git add data/vademecum-camara-tabaco.json
git commit -m "Vademécum Cámara de Tabaco: lista actualizada"
git push
```

Formato esperado del PDF: hojas apaisadas con dos bloques "Droga | Producto | Presentación".
Se lee el bloque izquierdo completo y después el derecho; si un nombre ocupa dos
líneas se une dentro de su celda. Si la Cámara cambia el diseño del PDF, hay que ajustar el script.

## Cuando llega un vademécum nuevo de APTM (PDF "Normas APTM - Vademecum")

```bash
node extraer-aptm.mjs "C:\ruta\al\Normas APTM - Vademecum.pdf"
```

Reemplaza `data/vademecum-aptm.json`. Cómo se arma cada fila:
- Droga = celda "Monodrogas"; Producto = cada celda de "Marcas Comerciales".
  Si una celda tiene varias marcas apiladas sin borde entre ellas, sale una fila por línea.
- Marcas al principio de una hoja sin monodroga: siguen la monodroga de la hoja anterior.
- "Prescriptos Por Especialistas", "Ver Antibióticos", etc.: Droga = acción terapéutica.
- APTM no informa presentación (queda vacía).
El script lista en "Revisar" las continuaciones y las celdas apiladas para controlarlas.
Publicar igual que arriba, con `git add data/vademecum-aptm.json`.

## Sumar otra obra social

1. Generá su JSON con el formato de arriba en `data/vademecum-<id>.json`.
2. Agregá una línea en `LISTAS`, al principio de `vademecum.js` (raíz del sitio):
   `{ id: '<id>', nombre: 'Nombre visible', archivo: 'data/vademecum-<id>.json' },`
