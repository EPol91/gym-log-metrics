# Corpo 3D del mockup (MakeHuman → `public/mockup-3d-corpo.bin`)

Strumenti gratis: Blender 4.5 LTS + estensione MPFB 2 (MakeHuman per Blender).
Le esportazioni di MakeHuman sono CC0 (libere da usare).

1. Corpo e forme da misure (Blender senza finestra):

   ```
   blender --background --python-exit-code 1 --python crea_corpo.py -- corpo.json "{\"muscle\":0.8,\"weight\":0.5}" "{\"torso-vshape-incr\":0.3}" "{\"ossa\":[[\"upperarm_l\",[0.27,0,-1]],[\"upperarm_r\",[0.27,0,-1]],[\"lowerarm_l\",[0.12,-0.15,-1]],[\"lowerarm_r\",[0.12,-0.15,-1]]]}"
   ```

   Argomenti: file di uscita, macro (genere, muscoli, peso…), dettagli (target fissi), posa (braccia lungo il corpo).

2. File per il mockup (altezza 1,80 m, zone dei muscoli, spostamenti per torace/vita/braccio/coscia/polpaccio):

   ```
   node converti.cjs corpo.json ../../public/mockup-3d-corpo.bin
   ```

Le zone dei muscoli sono regole su ossa, posizione e verso della superficie (in `converti.cjs`).

## Organi e muscoli veri (Z-Anatomy → `mockup-3d-organi.bin`, `mockup-3d-muscoli.bin`)

Fonte: Z-Anatomy (`Startup.blend` dentro `Z-Anatomy.zip` di github.com/Z-Anatomy/Models-of-human-anatomy), CC BY-SA 4.0, basato su
BodyParts3D © The Database Center for Life Science, CC BY-SA 2.1 JP. I file derivati restano CC BY-SA:
il credito sta nella pagina del mockup. **Non usare** rene e orecchio interno di Z-Anatomy (licenza non commerciale):
i reni del mockup sono disegnati nel codice.

1. Elenco dei pezzi da prendere (muscoli per zona, cuore, fegato, tiroide, ossa di testa/mani/piedi, vasi):

   ```
   node spec_za.cjs
   ```

2. Estrazione in Blender (il file di Z-Anatomy si apre senza i suoi script; non viene salvato):

   ```
   blender --background --disable-autoexec Startup.blend --python-exit-code 1 --python esporta_za.py -- spec.json za_estratto.json
   ```

   Lavora in una scena vuota a parte: valutare la scena di Z-Anatomy fa crollare Blender.

3. File per il mockup (organi già messi dentro il corpo MakeHuman, corpo scuoiato alto 1,80 m):

   ```
   node organi.cjs za_estratto.json ../../public
   ```

## Luce da studio e pavimento (Poly Haven, CC0)

`studio_small_09` (HDRI 1k) ridotta a 512×256 con `node hdr_mezzo.cjs in.hdr ../../public/mockup-3d-studio.hdr`;
pavimento `rubber_tiles` (colore, normale, ruvidità) ridotto a 512 px.
