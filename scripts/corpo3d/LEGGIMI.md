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
