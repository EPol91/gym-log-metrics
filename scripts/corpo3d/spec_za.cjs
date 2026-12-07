// genera spec.json per esporta_za.py
const fs = require('fs');
const MUS = {
  'Petto': ['Sternocostal head of pectoralis major muscle', 'Clavicular head of pectoralis major muscle', '(Abdominal part of pectoralis major muscle)'],
  'Deltoidi': ['Clavicular part of deltoid muscle', 'Acromial part of deltoid muscle'],
  'Deltoide posteriore': ['Scapular spinal part of deltoid muscle'],
  'Dorso alto': ['Descending part of trapezius muscle', 'Transverse part of trapezius muscle', 'Ascending part of trapezius muscle', 'Rhomboid major muscle', 'Rhomboid minor muscle', 'Infraspinatus muscle', 'Teres minor muscle'],
  'Dorsali': ['Latissimus dorsi muscle', 'Teres major muscle'],
  'Lombari': ['Iliocostalis lumborum muscle', 'Longissimus thoracis muscle'],
  'Bicipiti': ['Long head of biceps brachii', 'Short head of biceps brachii', 'Brachialis muscle'],
  'Tricipiti': ['Long head of triceps brachii', 'Lateral head of triceps brachii', 'Medial head of triceps brachii', 'Anconeus muscle'],
  'Addome': ['Rectus abdominis muscle', 'External abdominal oblique muscle'],
  'Glutei': ['Gluteus maximus muscle', 'Gluteus medius muscle'],
  'Quadricipiti': ['Rectus femoris muscle', 'Vastus lateralis muscle', 'Vastus medialis muscle'],
  'Femorali': ['Long head of biceps femoris', 'Short head of biceps femoris', 'Semitendinosus muscle', 'Semimembranosus muscle'],
  'Polpacci': ['Medial head of gastrocnemius', 'Lateral head of gastrocnemius', 'Soleus muscle'],
  'Base': ['Sternocleidomastoid muscle', 'Splenius capitis muscle', 'Serratus anterior muscle', 'Coracobrachialis muscle', 'Brachioradialis muscle',
    'Extensor carpi radialis longus', 'Extensor carpi radialis brevis', 'Extensor digitorum', 'Humeral head of extensor carpi ulnaris', 'Humeral head of flexor carpi ulnaris',
    'Flexor carpi radialis', 'Palmaris longus muscle', 'Superficial head of pronator teres', 'Sartorius muscle', 'Gracilis muscle', 'Adductor longus', 'Adductor magnus',
    'Pectineus muscle', 'Tensor fasciae latae', 'Iliotibial tract', 'Tibialis anterior muscle', 'Fibularis longus muscle', 'Extensor digitorum longus', 'Calcaneal tendon',
    'Temporalis muscle', 'Superficial part of masseter', 'Frontalis muscle', 'Occipitalis muscle',
    'Transversus abdominis muscle'], // parete profonda: chiude lo spiraglio tra i due retti
};
const spec = { mesh: {}, zone: {}, curve: [] };
for (const [r, l] of Object.entries(MUS)) spec.mesh['M:' + r] = { oggetti: l.flatMap((n) => [n + '.l', n + '.r']), a: 120, b: 0.025 };
spec.mesh['M:Base'].oggetti.push('Linea alba'); // unica, senza lato
spec.mesh['cuore'] = { oggetti: ['Right atrium', 'Right ventricle', 'Left atrium', 'Left ventricle'], a: 0, b: 0.5 };
spec.mesh['tronco polmonare'] = { oggetti: ['Pulmonary trunk'], a: 0, b: 1, ss: 1 };
spec.mesh['fegato'] = { oggetti: ['Liver'], a: 0, b: 1 };
spec.mesh['tiroide'] = { oggetti: ['Thyroid gland'], a: 0, b: 1, ss: 2 };
// ossa che si vedono in un corpo scuoiato: testa, mani, piedi, clavicole, sterno, rotule, tibie
spec.zone['ossa'] = { coll: '1: Skeletal system', a: 60, b: 0.04, scatole: [[0, 1, 1.47, 2], [0.17, 1, 0, 0.98], [0, 1, -1, 0.1]], nomi: ['Clavicle', 'Patella', 'Tibia', 'Manubrium of sternum', 'Body of sternum', 'Xiphoid'] };
spec.curve = ['Ascending aorta', 'Thoracic aorta', 'Abdominal aorta', 'Brachiocephalic trunk', 'Left common carotid artery', 'Right common carotid artery',
  'Left subclavian artery', 'Right subclavian artery', 'Superior vena cava', 'Inferior vena cava (thoracic part)', 'Inferior vena cava (abdominal part)',
  'Bifurcation of pulmonary trunk', 'Left superior pulmonary vein', 'Left inferior pulmonary vein', 'Right superior pulmonary vein', 'Right inferior pulmonary vein'];
fs.writeFileSync('spec.json', JSON.stringify(spec));
console.log('ok', Object.keys(spec.mesh).length);
