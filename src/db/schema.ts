// Modello dati ETP HEALTH
// Principi (Project Bible + Architettura v0):
// - Single source of truth: si salvano SOLO i dati grezzi. Metriche/score derivati a runtime.
// - Multi-tenant-ready: ogni record porta userId + timestamp, formato "sync-ready".
// - Nessun dato derivato su disco (gli Score NON hanno tabella).

export type ID = string
export type ISODate = string // 'YYYY-MM-DD'
export type ISODateTime = string // ISO 8601 completo

/** Campi comuni a ogni record: identità, proprietario, tracciamento per il sync futuro. */
export interface BaseRecord {
  id: ID
  userId: ID
  createdAt: ISODateTime
  updatedAt: ISODateTime
  /** true = eliminato logicamente (tombstone per sync); i grezzi non si cancellano fisicamente. */
  deleted?: boolean
}

export type Unit = 'kg' | 'lb'

export interface User extends BaseRecord {
  name: string
  unit: Unit
  /**
   * Obiettivo sedute/settimana. Resta per le stime che ragionano davvero a
   * settimane (fabbisogno, livello di attivita') e viene tenuto allineato al
   * ciclo qui sotto.
   */
  weeklyTarget: number
  /**
   * Il ciclo di allenamento vero: N sedute ogni M giorni, da una certa data.
   *
   * La settimana e' una griglia comoda, non la tua: 5 sedute ogni 8 giorni non
   * stanno in sette caselle. Giudicate a settimane danno 5 e poi 4, e la
   * continuita' si spezzava a ogni ciclo pur avendo fatto tutto.
   */
  cicloSedute?: number
  cicloGiorni?: number
  cicloInizio?: ISODate
  /**
   * Da quale app leggere i passi (il suo nome tecnico in Health Connect).
   * Vuoto = tutte sommate. Serve a far combaciare i numeri con quelli che vedi
   * nell app di chi li conta: Health Connect somma tutte le sorgenti, e due
   * conteggi diversi dello stesso giorno non si possono sommare senza mentire.
   */
  passiSorgente?: string
  locale: string // es. 'it'
  /** anno di nascita → età per le zone cardio (FCmax). Opzionale. */
  birthYear?: number
  /** frequenza cardiaca a riposo → zone cardio con formula HRR (Karvonen). Opzionale. */
  restingHr?: number
  /** FC max MISURATA (test reale). Se presente, usata al posto di 220−età per le zone. Opzionale. */
  hrMaxMeasured?: number
  /** altezza in cm → per l'FFMI. Opzionale. */
  heightCm?: number
  /** sesso biologico → migliora la stima calorica (formula Keytel). Opzionale. */
  sex?: 'm' | 'f'
  /** livello di attivita dichiarato: se assente si deduce dalle sedute settimanali. */
  activityLevel?: ActivityLevel
  /** formula per il metabolismo basale. Default: Mifflin-St Jeor. */
  bmrFormula?: BmrFormula
  /** blocchi del Coach attivi. Assente = tutti tranne la nutrizione. */
  coachBlocks?: CoachBlock[]
  /** durata predefinita del timer di recupero (secondi). */
  restDefaultSec?: number
  /** true dopo il primo avvio guidato (onboarding). */
  onboarded?: boolean
  /** target giornalieri opzionali per il contesto nutrizione */
  waterTarget?: number
  saltTarget?: number
  /**
   * Ordine dei riquadri in Oggi. Sta qui e non nella memoria di sessione perche'
   * e' una scelta tua, non uno stato temporaneo: deve sopravvivere alla chiusura
   * dell'app e viaggiare nel backup insieme al resto.
   */
  todayCards?: string[]
  /** Quale suono fanno i timer: la chiave di una voce in `util/suoni`. */
  suonoTimer?: string
  /** Volume dei segnali in cuffia, in centesimi. Dall'altoparlante restano pieni. */
  volumeBip?: number
  /** 🦠RS acceso. Assente = acceso: e' il comportamento voluto, si spegne apposta. */
  rsActive?: boolean
  /** Data d'inizio della settimana 1 del protocollo del coach. */
  rsStart?: ISODate
  /**
   * I cicli che hai chiuso a mano, per data: quando salti un giro o riparti da
   * capo, il conteggio non si perde e riprende dal giorno dopo.
   */
  cicliChiusiAMano?: ISODate[]
  /** Lavoro e fasce dei pasti. Assente = quelli di partenza (vedi tempo/orari). */
  orari?: OrariUtente
  /** A che ora prendi gli integratori fuori pasto, momento per momento: «Pre-Nanna» → «23:30». */
  oreIntegratori?: Record<string, string>
  /** Il peso a cui vuoi arrivare (Corpo → «da obiettivo»). */
  pesoObiettivo?: number
  /** Le uscite dall'ufficio piu' tardi del solito, giorno per giorno: «HH:MM». */
  uscite?: Record<ISODate, string>
  /** Chiedere conferma di RS al primo rientro della giornata. */
  rsAskDaily?: boolean
  /**
   * Il piano alimentare del coach com'è adesso.
   *
   * Prima stava scritto nel codice, e solo chi tocca il codice poteva
   * aggiornarlo: il coach cambiava HIGH ON e l'app continuava col vecchio. Qui
   * lo aggiorni tu, incollandolo dalla sua app. Assente = il piano di fabbrica.
   */
  rsPiano?: PianoRsSalvato
  /**
   * Gli esercizi del coach abbinati ai tuoi, scelti da te: «D5|rear delt fly
   * manubri su panca inclinata» → id del tuo esercizio. Solo quello che hai
   * confermato: un alias messo all'import non vale come scelta.
   */
  rsAbbinamenti?: Record<string, string>
  /** Esercizi che il coach ha tolto e tu tieni nella seduta: «D5|id». */
  rsTenuti?: string[]
  /** Prescrizioni del coach che hai scelto di non seguire: «D2|id» → la sua prescrizione di allora. */
  rsPrescrizioniTenute?: Record<string, string>
  /**
   * Com'erano le sedute 🦠 dal giorno di ogni revisione salvata (codice → nome
   * del template e id degli esercizi, in ordine). L'aderenza di una seduta fatta
   * da quel giorno in poi si conta su questa versione; le sedute di prima della
   * prima revisione restano sulla scheda scritta nel codice.
   */
  rsSeduteStorico?: { dal: string; sedute: Record<string, { nome: string; ids: string[] }> }[]
  /**
   * La ciclizzazione dei carboidrati, sette lettere da lunedi' a domenica:
   * L = giornata LOW, H = giornata HIGH. Vive qui e non nel codice perche' il
   * coach la cambia, e cambiarla deve costare dieci secondi.
   */
  rsCiclo?: string
  /** Chi comanda il piano sul telefono. Assente = RS, com'e' sempre stato. */
  pianoFonte?: PianoFonte
  /** Il piano di RS com'era quando sei passato a EP: serve per tornare indietro. */
  pianoRsTenuto?: PianoTenuto
  /**
   * Schermo acceso durante l'allenamento. Non e' comodita': col telefono in
   * standby Android sospende la pagina e la fascia smette di consegnare
   * battiti — meta' seduta senza cuore registrato. Default acceso.
   */
  schermoAcceso?: boolean
  /**
   * I tag della nota del giorno (Corpo), nell'ordine in cui li vuoi vedere.
   * Assente = quelli di partenza (vedi db/noteCorpo). Li aggiungi, rinomini ed
   * elimini tu: eliminarne uno lo toglie da qui, non dai giorni dove l'hai messo.
   */
  tagNote?: string[]
}

/**
 * Una giornata di 🦠RS.
 *
 * Dentro ci stanno SOLO i valori che hai scritto tu: il resto si ricalcola dai
 * tuoi dati a ogni apertura. Salvare anche i valori automatici significherebbe
 * avere due verita' sullo stesso dato, e non sapere piu' quale guardare.
 */
export interface RsDay extends BaseRecord {
  date: ISODate
  /** I campi corretti a mano: vincono sul calcolo finche' non li rimetti in automatico. */
  overrides: Record<string, string>
  /** La riga che aggiungi tu alla nota composta dai fatti. */
  nota?: string
  /** Stato verso il coach. Serve dal passo dell'invio, ma nasce con la riga. */
  stato?: 'da-inviare' | 'inviato' | 'modificato'
  inviatoAt?: ISODateTime
}

/** Uno scomparto pieno del portapillole, come lo scrive il Cockpit. */
export interface Integratore {
  /** il numero dello scomparto, da 1, riga per riga */
  n: number
  nome: string
  dose: string
  /** «Colazione», «Pranzo + Cena»…: due momenti uniti da « + » = due volte al giorno */
  momento: string
  /** true col pasto, false lontano dai pasti, null non conta */
  pasto: boolean | null
}

/**
 * Una tabella degli integratori arrivata dal Cockpit: l'id e' la sua versione.
 * Si tengono tutte, perche' ogni giorno si legge con quella che valeva allora.
 */
export interface IntegTabella extends BaseRecord {
  /** quando e' arrivata al Worker, e da quale sede */
  at: ISODateTime
  da: string
  cfg: { cols: number; rows: number; w: number; h: number; etOn: boolean; etC: string[]; etR: string[] }
  celle: Integratore[]
}

/**
 * Un integratore segnato come preso. Nome, dose e scomparto sono quelli di quel
 * momento: se poi la tabella cambia, la presa resta com'era.
 */
export interface IntegPresa extends BaseRecord {
  date: ISODate
  momento: string
  cella: number
  nome: string
  dose: string
  pasto: boolean | null
  /** quando l'hai segnato */
  alle: ISODateTime
}

// --- Kit: giornate pronte per quando serve -------------------------------------

/** Da dove si legge una voce del kit che si spunta da sola. */
export type DatoKit = 'pesata' | 'sale' | 'passi' | 'integratori' | 'cena' | 'letto' | 'sonno' | 'sudore' | 'seduta'
export type SezioneKit = 'mattino' | 'pasti' | 'integratori' | 'movimento'
/** Il numero che dice se il kit ha funzionato. Assente = lo dici tu. */
export type MisuraKit = 'peso' | 'sonno' | 'hrv'

export interface VoceKit {
  id: string
  sezione: SezioneKit
  testo: string
  /** la riga piccola sotto */
  sotto?: string
  dato?: DatoKit
  /** il limite scritto da te: grammi di sale (massimo), passi e ore di sonno (minimo) */
  numero?: number
  /** «entro le 23:00»: per cena e letto, e accanto alle ore di sonno */
  ora?: string
  /** vale solo nei giorni ON, o solo negli OFF */
  solo?: 'ON' | 'OFF'
  /** perche' c'e': si legge toccando il riquadro */
  perche?: string
}

/**
 * Un kit: lo scrivi tu, qui o nel Cockpit. Viaggia fra i due attraverso il
 * Worker, e di ogni kit vale la versione con `updatedAt` piu' recente.
 */
export interface Kit extends BaseRecord {
  nome: string
  icona: 'goccia' | 'luna' | 'foglia' | 'cuore' | 'valigia'
  giorniMin: number
  giorniMax: number
  /** mostra il bicchiere di Cibo, con l'obiettivo d'acqua del tuo piano */
  acqua: boolean
  voci: VoceKit[]
  nota?: string
  misura?: MisuraKit
  /** i litri del kit, se non sono quelli del piano */
  litri?: { ON?: number; OFF?: number }
  /** la schermata col corpo che si svuota: per i kit che si giudicano dal peso */
  corpo?: boolean
  /** cene salate di prima dei tag: servono a sapere in quanto rientri di solito */
  sere?: { d: ISODate; sushi?: boolean }[]
  /** un modello ancora da rivedere: non si avvia finche' non lo salvi tu */
  bozza?: boolean
}

export interface ValoriKit { peso?: number; vita?: number; fc?: number; hrv?: number; sonno?: number }

/** Un kit avviato: com'era scritto quel giorno, cosa hai fatto e com'e' andata. */
export interface KitUso extends BaseRecord {
  kitId: ID
  /** la copia del kit all'avvio: cambiarlo dopo non cambia le volte passate */
  kit: Pick<Kit, 'nome' | 'icona' | 'acqua' | 'voci' | 'nota' | 'misura' | 'litri' | 'corpo'>
  /** la cena salata che l'ha fatto partire: le mattine si contano da li' */
  sera?: ISODate
  sushi?: boolean
  dal: ISODate
  giorni: number
  /** perche' l'hai avviato: i tag dei giorni prima */
  perche?: string
  /** le voci spuntate a mano, giorno per giorno */
  segni: Record<ISODate, string[]>
  /** prima e dopo: si ricalcola finche' arrivano i dati, poi resta */
  prima?: ValoriKit
  dopo?: ValoriKit
  fatte?: number
  totali?: number
  /** com'e' andata detto da te: vince sul conto dell'app */
  giudizio?: 'si' | 'poco' | 'no'
  /** i chili in piu' rimasti alla fine, e quanti ne restano di solito senza kit */
  rientro?: { extra: number; solito?: number }
  /** l'hai chiuso tu dopo aver visto com'e' andata */
  chiuso?: boolean
}

// --- Lab: esperimenti su di te ---------------------------------------------------

export type MisuraLab = 'sonno' | 'profondo' | 'hrv' | 'recupero' | 'peso'

/** Provi una cosa per qualche giorno e la confronti coi giorni prima. */
/**
 * Lab › Ricostituzione: un flacone sciolto. Quantita' e dose sono le tue; la
 * siringa e' quella con cui la tiri (tacche U-100: 100 = 1 ml).
 */
export interface Flacone extends BaseRecord {
  nome: string
  quantita: number
  unita: 'mg' | 'UI'
  acquaMl: number
  dose: number
  unitaDose: 'mg' | 'mcg' | 'UI'
  siringa: 30 | 50 | 100
  /** il giorno in cui l'hai sciolto */
  sciolto: ISODate
  /** shot segnati */
  fatte: number
  /** finito o buttato: esce dall'elenco */
  finito?: ISODate
}

export interface Prova extends BaseRecord {
  nome: string
  misura: MisuraLab
  dal: ISODate
  giorni: number
  /** fermata prima della fine */
  fermata?: ISODate
}

/**
 * Il check settimanale per il coach: il testo (composto e poi corretto da te),
 * le foto e lo stato verso di lui.
 */
export interface RsCheck extends BaseRecord {
  settimana: number
  testo: string
  stato: 'da-inviare' | 'inviato' | 'modificato'
  inviatoAt?: ISODateTime
  /** foto scelte da te, tenute qui finche' non partono */
  foto: string[]
}

/** Livello di attivita quotidiana: moltiplica il metabolismo basale. */
/** Una giornata del piano del coach: i suoi totali e i suoi pasti, coi suoi grammi. */
export interface GiornataPianoRs {
  key: string
  nome: string
  targets: { kcal: number; protein: number; carbs: number; fat: number }
  /** Litri d'acqua al giorno. */
  acqua: number
  /** Acqua (L) e sale (g) decisi nel Cockpit per questa giornata, con il giorno da cui valgono. */
  acquaSale?: { dal: ISODate; acqua: number; sale: number }[]
  pasti: {
    nome: string
    righe: { alimento: string; g: number }[]
    /** I macro del pasto come li scrive il coach nella sua app (dal 16.11.2026; prima non si salvavano). */
    macro?: { kcal: number; carbs: number; protein: number; fat: number }
  }[]
}

export interface PianoRsSalvato {
  /** Quando l'hai aggiornato: senza, non sai se stai guardando il piano di oggi. */
  aggiornato: ISODate
  /** Quando il coach ha pubblicato questa versione: dice se ce n'è una più nuova. */
  pubblicato?: ISODateTime
  giornate: GiornataPianoRs[]
}

export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'high' | 'veryHigh'
/** Formula per il metabolismo basale. */
export type BmrFormula = 'mifflin' | 'harris' | 'katch'

export interface Gym extends BaseRecord {
  name: string
  isDefault: boolean
  lat?: number
  lng?: number
}

export type MuscleGroup =
  | 'petto' | 'schiena' | 'spalle' | 'bicipiti' | 'tricipiti'
  | 'quadricipiti' | 'femorali' | 'glutei' | 'polpacci' | 'core' | 'altro'

/** Catalogo esercizi: libreria integrata (isCustom=false) + custom utente (isCustom=true).
 *  `aliases` serve all'anti-duplicato (identità stabile per Exercise Intelligence/PR). */
export interface Exercise extends BaseRecord {
  name: string
  muscle: MuscleGroup
  isCustom: boolean
  aliases: string[]
  /** recupero predefinito per questo esercizio (secondi), ricordato tra le sedute */
  restSec?: number
  /** Il tempo scelto da te al posto di quello della scheda, per recupero scritto: «180-240» → 210 (rs/recupero.ts). */
  recuperi?: Record<string, number>
  /** regolazioni macchina (sellino, poggiapetto, schienale…), testo libero ricordato tra le sedute */
  settings?: string
  /** inclinazione dello schienale in gradi, misurata col telefono: 0 = piano, 90 = verticale */
  inclinazione?: number
  /** una tua foto della macchina (dataURL ridotta): il piede sulla pedana si spiega male a parole */
  foto?: string
}

export type WorkoutType =
  | 'push' | 'pull' | 'legs' | 'upper' | 'lower' | 'fullbody' | 'brosplit' | 'custom'

/** Risposte del check pre-workout (scale 0-100, vedi SCORE_FORMULE.md). Dato grezzo. */
export interface ReadinessCheck {
  sleep: number // 0-100
  fatigue: number // 0-100 (già invertito: 100 = nessuna stanchezza sistemica)
  soreness?: number // 0-100 (già invertito: 100 = nessun indolenzimento/DOMS). Assente nelle sedute pre-2026-07.
  energy: number // 0-100
  /**
   * 0-100, già invertito: 100 = per niente stressato.
   *
   * Assente nei check di prima: senza, il Readiness resta sulla formula vecchia
   * — un punteggio che si sposta da solo sullo storico non è un miglioramento,
   * è un confronto rotto.
   */
  stress?: number
  /**
   * 0-100: la voglia di allenarti. NON entra nel Readiness: è spinta, non
   * recupero. Un corpo distrutto in una bella giornata resta un corpo distrutto,
   * e sommarla all'energia sarebbe contare due volte la stessa cosa. Serve al
   * coach e a leggere la giornata.
   */
  motivation?: number
}

/**
 * Storico dell'obiettivo settimanale: ogni cambio è registrato con la data.
 * Serve al Consistency per giudicare ogni settimana con l'obiettivo valido ALLORA,
 * invece di applicare retroattivamente quello di oggi.
 */
export interface WeeklyGoalChange extends BaseRecord {
  date: ISODate
  target: number
}

/** Check del giorno fatto dalla Home, senza allenamento. Una voce per data. */
export interface DailyReadiness extends BaseRecord {
  date: ISODate
  check: ReadinessCheck
}

export interface WorkoutSession extends BaseRecord {
  gymId: ID | null
  date: ISODate
  type: WorkoutType
  startedAt: ISODateTime
  finishedAt: ISODateTime | null
  /** Secondi da NON contare nella durata: tempo trascorso mentre la seduta era chiusa
   *  (riaperta dopo). Senza, riaprendo il giorno dopo il cronometro segnerebbe ore. */
  pausedSec?: number
  /** snapshot della fase attiva al momento della seduta (per Performance phase-aware) */
  phaseId: ID | null
  readiness: ReadinessCheck | null
  notes: string
  /**
   * Le letture della fascia durante TUTTA la seduta, campionate: istante della
   * prima, passo in secondi, battiti in fila. Senza l'orario di ogni lettura non
   * si potrebbe distinguere il cuore della seduta da quello del solo cardio.
   */
  hr?: { t0: ISODateTime; step: number; bpm: number[] }
  /**
   * Il template da cui e''' partita la seduta. E''' l'''unica prova certa di CHI ha
   * scritto l'''allenamento: indovinarlo dai nomi degli esercizi marcava come
   * "del coach" sedute mie che usavano gli stessi attrezzi.
   */
  srcTemplateId?: ID | null
}

/** Un esercizio dentro una seduta (contiene i suoi set). */
export interface ExerciseEntry extends BaseRecord {
  sessionId: ID
  exerciseId: ID
  order: number
  /**
   * Superset / triset: gli esercizi con lo stesso `groupId` si eseguono di fila,
   * senza recupero in mezzo. Il recupero parte a fine giro. Assente = esercizio singolo.
   */
  groupId?: ID
  /** Posizione dentro il gruppo: 0 = A, 1 = B, 2 = C. */
  groupOrder?: number
  /**
   * L'esercizio della scheda che questo ha sostituito, solo in questa seduta
   * («Horizontal calf press al posto di Standing calf raises»). La scheda non
   * cambia; la prescrizione del coach resta quella dell'originale.
   */
  alPostoDi?: ID
  /** I fastidi segnati in questa seduta: uno per esercizio (vedi `Fastidio`). */
  fastidi?: Fastidio[]
}

/** Cosa hai dovuto fare, non quanto fa male. Si salva la parola: chi legge il backup la capisce senza dizionario. */
export type LivelloFastidio = 'lo sento' | 'mi limita' | 'mi ferma'

/**
 * Un fastidio su un esercizio. Porta con se' l'esercizio: se dopo lo
 * sostituisci, il fastidio resta di quello che te l'ha dato, non del nuovo.
 */
export interface Fastidio { exerciseId: ID; livello: LivelloFastidio; dove: string }

/** Una serie. RPE opzionale (fallback su e1RM). PR è derivato → NON salvato qui, calcolato. */
export interface SetEntry extends BaseRecord {
  entryId: ID
  order: number
  weight: number
  reps: number
  rir?: number // Reps In Reserve (0 = cedimento). Opzionale.
  restSec?: number
  isWarmup?: boolean
}

/**
 * Un tag della nota del giorno. Si salva il nome, non un codice: chi legge il
 * backup (l'autogestione) lo capisce senza dizionario. `ieri` = parla della
 * sera prima («sushi ieri sera»), cosa normale per una pesata del mattino.
 */
export interface TagNota { t: string; ieri?: boolean }

export interface BodyMeasurement extends BaseRecord {
  date: ISODate
  weight: number
  bodyFat?: number
  /** circonferenze (cm), opzionali: ogni 2 settimane, mattina a digiuno */
  waist?: number // vita all'ombelico
  waistNarrow?: number // vita stretta: il punto più stretto del busto
  arm?: number // braccio dx contratto
  thigh?: number // coscia dx a metà
  chest?: number
  /** nota del giorno: testo libero più tag */
  note?: string
  tags?: TagNota[]
  /** Pesata arrivata con lo storico importato, non scritta in ETP: l'archivio di Autogestione la salta. */
  importato?: 'cockpit' | 'pol'
  /** La nota importata dice solo il tipo di giornata o di seduta: niente punto azzurro sul grafico. */
  soloGiornata?: boolean
  /**
   * Tag automatici che quel giorno hai tolto (es. «poco sonno» quando WHOOP
   * sbaglia la notte). L'automatico non si salva, si ricalcola: si salva solo
   * l'eccezione.
   */
  tagNo?: string[]
}

export type NutritionDayType = 'on' | 'off' | 'reload'
export type NutritionStatus = 'seguito' | 'parziale' | 'no'

/** SOLO contesto per l'AI. NON entra nei calcoli degli Score (decisione 2026-07-19). */
export interface NutritionContext extends BaseRecord {
  date: ISODate
  dayType?: NutritionDayType | null // null = deselezionato
  water?: number
  salt?: number
  status?: NutritionStatus | null // null = deselezionato
  /**
   * L'obiettivo di quel giorno dopo «Aggiusta la giornata», quando con due pasti
   * saltati i grassi si fermano a quelli della ON e il resto diventa carbo. Vale
   * solo finche' la giornata scelta e' la stessa (`tipo`).
   */
  obiettivoAggiustato?: { tipo: string; targets: { kcal: number; protein: number; carbs: number; fat: number } }
}

// --- Dieta / macro -----------------------------------------------------------

/** Valori nutrizionali per 100 g (o 100 ml per i liquidi). */
export interface Macros {
  kcal: number
  protein: number
  carbs: number
  fat: number
  /** Dettaglio dei grassi, come sta scritto sulla confezione. Tutti facoltativi. */
  satFat?: number
  monoFat?: number
  polyFat?: number
  transFat?: number
  fiber?: number
  sugar?: number
  /** Sale in g. Il sodio sta a parte perché molte etichette danno solo quello. */
  salt?: number
  sodium?: number
  cholesterol?: number
  potassium?: number
  calcium?: number
  iron?: number
  /** Vitamine in % del valore giornaliero, come le danno le etichette. */
  vitA?: number
  vitC?: number
  vitD?: number
}

/** Da dove arriva l'alimento. `mine` = creato a mano dall'utente. */
export type FoodSource = 'base' | 'off' | 'mine'

/**
 * Alimento in libreria. SEMPRE modificabile, anche se arrivato da un database:
 * i valori dei database sono spesso approssimativi o non aggiornati, quelli sulla
 * confezione comandano. `edited` marca le correzioni dell'utente, che non vengono
 * MAI sovrascritte da un aggiornamento esterno.
 */
export interface Food extends BaseRecord {
  name: string
  brand?: string
  barcode?: string
  per100: Macros
  /** Porzione tipica in grammi (es. 1 uovo = 55 g), per l'inserimento rapido. */
  servingG?: number
  servingLabel?: string
  source: FoodSource
  edited?: boolean
  favorite?: boolean
  /** Ultimo utilizzo: alimenta l'elenco "Recenti". */
  lastUsedAt?: ISODateTime
  /**
   * Tolto dalla libreria: non compare piu' in elenchi e ricerca, ma resta
   * salvato. Il diario passato, le giornate tipo e le ricette che lo usano
   * continuano a funzionare — e l'avvio non lo ricrea, perche' c'e'.
   */
  nascosto?: boolean
  /** Nascosto perche' nel Cockpit l'hai unito a questo, o corretto in questo (rs/doppioni.ts). */
  sostituitoDa?: ID
}

/**
 * Giornata tipo: una giornata alimentare intera salvata come modello, pasti
 * compresi. Serve ai giorni che si ripetono uguali - ON e OFF di uno split -
 * per non ricompilarli da capo ogni volta.
 *
 * Le righe portano una copia dei macro come le righe del diario: se domani
 * correggi un alimento, le giornate gia applicate non cambiano da sole.
 */
export interface DayTemplateItem {
  foodId: ID
  grams: number
  recipeId?: ID
  portions?: number
  macrosSnapshot?: Macros
  nameSnapshot?: string
  /**
   * 🦠RS: cosa aveva prescritto il coach su questa riga, prima delle tue
   * correzioni. Resta qui anche se cambi alimento o grammi: senza, dopo una
   * sostituzione il report direbbe che hai seguito il piano alla lettera.
   */
  rsOriginale?: { nome: string; g: number }
  /** Al suo posto puo' andare questo, coi suoi grammi (merluzzo o petto di pollo): in Cibo si scambia con un tocco. */
  alternativa?: { foodId: ID; grams: number }
}

export interface DayTemplateMeal {
  name: string
  order: number
  items: DayTemplateItem[]
  /** Come si chiama la versione 1, quella di `items`, quando ce n'e' piu' di una. */
  nomeVersione?: string
  /** Lo stesso pasto in altri modi: versione 2, 3… In Cibo si scelgono coi numeri accanto al nome. */
  versioni?: { nome?: string; items: DayTemplateItem[] }[]
}

export interface DayTemplate extends BaseRecord {
  name: string
  meals: DayTemplateMeal[]
  /** ultimo utilizzo: i modelli che usi davvero stanno in cima */
  lastUsedAt?: ISODateTime
  /**
   * 🦠RS: l'hai corretta a mano. Reimportare il protocollo non la sovrascrive:
   * le tue correzioni valgono piu' di una copia fresca del piano.
   */
  modificata?: boolean
  /** Copia di una giornata di RS, tenuta quando il piano e' passato a EP (vedi DayType). */
  conservata?: boolean
  /** I pasti sono arrivati dal Cockpit con questo foglio (il suo numero): tornando a RS lasciano il posto ai suoi. */
  dalFoglio?: number
}

export type MealKey = 'colazione' | 'pranzo' | 'cena' | 'spuntino'

/**
 * Pasto di una giornata. È un record, non una voce fissa nel codice: puoi
 * aggiungerne, rinominarli, eliminarli e riordinarli giorno per giorno.
 */
export interface Meal extends BaseRecord {
  date: ISODate
  name: string
  order: number
  /**
   * A che ora hai FINITO di mangiarlo, «HH:MM». Serve all'analisi del tempo — fra cena
   * e letto, fra allenamento e cena — e non tocca né il diario né RS.
   */
  ora?: string
  /** Pasto saltato: solo per l'analisi del tempo. Diario e RS restano come sono. */
  saltato?: boolean
  /** Saltato e poi «Aggiusta la giornata» confermato: le sue righe sono passate sugli altri pasti (rs/aggiusta.ts). */
  aggiustato?: boolean
  /** I macro e gli alimenti che il pasto aveva, tolti dall'aggiusta: un secondo aggiusta riparte dal piano esatto. */
  fuori?: { carbs: number; protein: number; fat: number; cibi: string[] }
  /** Quale versione della giornata tipo stai mangiando (0 o niente = la prima). */
  versione?: number
}

/** Una fascia oraria in cui di solito mangi: «Pranzo 12:30 → 13:30». */
export interface FasciaPasto { nome: string; dalle: string; alle: string }

/**
 * Gli orari che l'app non puo' sapere da sola.
 *
 * Sonno (WHOOP), allenamento (le sedute) e pasti (l'ora in Cibo) arrivano da
 * soli: qui ci sono il lavoro e le fasce in cui di solito mangi, che servono a
 * disegnare la giornata e a ricordarti l'ora di un pasto che non hai segnato.
 */
export interface OrariUtente {
  lavoro?: {
    /** giorni della settimana come Date.getDay(): 0 = domenica, 1 = lunedi' */
    giorni: number[]
    entrata: string
    uscita: string
    /** fino a quando a volte esci piu' tardi */
    uscitaFinoA?: string
    pausa?: { dalle: string; alle: string }
  }
  /** le fasce dei pasti, in ordine: la prima va al primo pasto del giorno, l'ultima all'ultimo */
  pasti: FasciaPasto[]
}

/**
 * Una riga del diario: alimento + quantità dentro un pasto.
 *
 * Una riga può anche essere una RICETTA intera invece di un singolo alimento.
 * In quel caso `recipeId` è valorizzato e `foodId` resta vuoto: la riga porta con sé
 * i macro del momento in cui l'hai aggiunta (`macrosSnapshot`) e il nome di allora
 * (`nameSnapshot`). Congelarli è voluto — se domani correggi la ricetta, il diario
 * di ieri deve restare quello che hai davvero mangiato.
 */
export interface FoodLog extends BaseRecord {
  date: ISODate
  mealId: ID
  foodId: ID
  /** grammi dell'alimento; per una ricetta a grammi è il peso di piatto pesato. 0 per le ricette a porzioni. */
  grams: number
  order: number
  /** riga-ricetta: id della ricetta di provenienza */
  recipeId?: ID
  /** riga-ricetta a porzioni: quante porzioni (anche 0,5) */
  portions?: number
  /** riga-ricetta: macro congelati all'inserimento */
  macrosSnapshot?: Macros
  /** riga-ricetta: nome di allora, così la riga resta leggibile anche se la ricetta sparisce */
  nameSnapshot?: string

  // --- 🦠RS ---------------------------------------------------------------
  /**
   * Questa riga viene dal piano del coach: nome e grammi come li ha prescritti.
   * Se l'alimento poi cambia (riso → patate) qui resta scritto cosa c'era,
   * perche' una sostituzione e' piano seguito, non piano disatteso.
   */
  rsPlanned?: { nome: string; g: number }
  /**
   * Spuntata: mangiata davvero. Solo le righe spuntate finiscono nei totali che
   * vanno al coach; nel TUO diario conta tutto, spuntato o no.
   */
  rsDone?: boolean
  /**
   * Toccata da «Aggiusta la giornata» dopo un pasto saltato: i grammi di prima
   * (0 = riga del pasto in piu'). Conta come piano seguito, non come fuori piano.
   */
  aggiusta?: { daG: number }
  /** Con cosa si puo' scambiare questa riga, e quanti grammi (vedi DayTemplateItem). */
  alternativa?: { foodId: ID; grams: number }
}

/**
 * Combinazione riutilizzabile di alimenti (es. "colazione tipo").
 * @deprecated Assorbita dalle ricette nella v11: un pasto salvato è una ricetta
 * a 1 porzione senza procedimento. La tabella resta solo per la migrazione.
 */
export interface SavedMeal extends BaseRecord {
  name: string
  items: { foodId: ID; grams: number }[]
}

// --- Ricette -----------------------------------------------------------------

/**
 * Come si conta una ricetta. Deciso una volta nell'editor, comanda tutto il resto:
 * la scalatura nel dettaglio, cosa chiede l'aggiunta al diario, come si legge la riga.
 * - `servings` — la ricetta fa N porzioni; nel diario aggiungi «1 porzione».
 * - `grams`    — la ricetta rende N grammi di piatto finito; nel diario pesi e aggiungi «180 g».
 */
export type RecipeMode = 'servings' | 'grams'

/**
 * Quantità che non si pesano: sale, spezie, dolcificante. Metterci dei grammi
 * sarebbe inventarli, e i loro macro sono comunque zero — ma nella lista degli
 * ingredienti devono comparire lo stesso.
 */
export type RecipeQta = 'pizzico' | 'qb'

/** Un ingrediente: punta alla libreria alimenti, così una correzione lì ricalcola le ricette. */
export interface RecipeItem { foodId: ID; grams: number; qta?: RecipeQta }

/** Sezione della ricetta (Base, Crema, Finitura…). Una ricetta semplice ne ha una sola. */
export interface RecipeGroup { name: string; items: RecipeItem[] }

export interface Recipe extends BaseRecord {
  name: string
  mode: RecipeMode
  /** se mode = 'servings': porzioni di riferimento della dose scritta */
  servings?: number
  /** se mode = 'grams': peso del piatto FINITO (in cottura si perde acqua, è meno del crudo) */
  yieldG?: number
  groups: RecipeGroup[]
  steps: string[]
  /** foto del piatto (dataURL, ridimensionata): copertina delle slide da postare */
  photo?: string
  note?: string
  timeMin?: number
  tags?: string[]
  favorite?: boolean
  lastUsedAt?: ISODateTime
}

export interface VersioneTarget {
  /** Il primo giorno in cui valgono (gg locale, aaaa-mm-gg). */
  dal: string
  targets: { kcal: number; protein: number; carbs: number; fat: number }
}

/**
 * Tipo di giornata con i suoi obiettivi (ON / OFF / Reload di partenza, altri
 * aggiungibili). `builtin` marca i tre iniziali: si possono modificare ma non eliminare.
 */
export interface DayType extends BaseRecord {
  key: string
  name: string
  /** Gli obiettivi di adesso. Per un giorno passato valgono quelli di `storico`. */
  targets: { kcal: number; protein: number; carbs: number; fat: number }
  /**
   * Gli obiettivi nel tempo, dal piu' vecchio: ognuno vale dal suo giorno fino
   * al successivo. Quando il coach cambia i macro si aggiunge una versione, e i
   * giorni gia' passati restano confrontati con quelli che valevano allora.
   */
  storico?: VersioneTarget[]
  /** true se gli obiettivi sono stati scritti a mano: il ricalcolo automatico non li tocca. */
  manual?: boolean
  order: number
  builtin?: boolean
  /** Copia di una giornata di RS, tenuta quando il piano e' passato a EP: si usa come le tue, non e' il piano. */
  conservata?: boolean
}

/**
 * Da dove arriva il valore di un'abitudine. Oggi si scrive solo a mano, ma il campo
 * c'è dal primo giorno: quando l'app girerà dentro un wrap nativo, Health Connect
 * scriverà qui i passi senza nessuna migrazione dei dati.
 */
/**
 * Blocchi del Coach. Sono acceso/spento perche' cosa vale la pena guardare
 * lo decide chi si allena, non chi scrive l'app.
 */
export type CoachBlock = 'salute' | 'nutrizione' | 'carico' | 'allenamento' | 'riconoscimenti'

export type HabitSource = 'manual' | 'healthConnect' | 'whoop'

/** Abitudine da seguire nel tempo: oggi solo i passi, la tabella è già generica. */
export interface Habit extends BaseRecord {
  /** chiave stabile: 'steps', domani 'water', 'sonno'… */
  key: string
  name: string
  /** obiettivo giornaliero, nell'unità dell'abitudine */
  target: number
  unit: string
  /** sorgente da cui ci si aspetta il dato: decide cosa mostrare finché non arriva */
  source: HabitSource
  active: boolean
  order: number
}

/** Valore di un'abitudine in un giorno: una riga per abitudine e data. */
export interface HabitEntry extends BaseRecord {
  habitKey: string
  date: ISODate
  value: number
  /** chi ha scritto il valore: un dato automatico non va sovrascritto da uno a mano */
  source: HabitSource
  /**
   * L'app che ha contato davvero, col nome che ha sul telefono («WHOOP»,
   * «Samsung Health»). `source` dice solo se è WHOOP o no; qui c'è il nome,
   * perché 13.974 passi senza sapere chi li ha contati non si giudicano.
   */
  origine?: string
}

/**
 * Una giornata come la vede WHOOP. Copia locale di un dato altrui: si può
 * ricostruire in qualsiasi momento risincronizzando, quindi non entra nei backup
 * come verità e non sovrascrive mai quello che scrivi tu nel Check.
 */
export interface WhoopDay extends BaseRecord {
  date: ISODate
  /** 0-100 */
  recovery?: number
  /** HRV in millisecondi (rMSSD) */
  hrv?: number
  restingHr?: number
  spo2?: number
  skinTempC?: number
  /** 0-100 */
  sleepPerf?: number
  sleepHours?: number
  /** Quando sei andato a letto e quando ti sei svegliato: il coach li chiede. */
  sleepStart?: ISODateTime
  sleepEnd?: ISODateTime
  sleepEfficiency?: number
  respiratoryRate?: number
  /** Le fasi della notte, in minuti, come le conta WHOOP. Profondo = SWS. */
  sleepLightMin?: number
  sleepDeepMin?: number
  sleepRemMin?: number
  /** Sveglio mentre eri a letto. */
  sleepAwakeMin?: number
  /** Quanto sonno ti serviva quella notte: base + debito + sforzo recente − pisolini. */
  sleepNeededMin?: number
  /** 0-21 */
  strain?: number
  kcal?: number
  avgHr?: number
  maxHr?: number
  syncedAt: ISODateTime
}

/** Un allenamento registrato da WHOOP (anche quelli fatti fuori dall'app). */
export interface WhoopWorkout extends BaseRecord {
  whoopId: string
  date: ISODate
  sport?: string
  start: ISODateTime
  end: ISODateTime
  strain?: number
  kcal?: number
  avgHr?: number
  maxHr?: number
  distanceM?: number
}

export type CardioMethod = 'standard' | 'hrr'
/** Le kcal del cardio: dai watt della macchina o dal battito (Keytel). */
export type KcalMethod = 'watt' | 'keytel'
export type CardioType =
  | 'corsa' | 'camminata' | 'tapis' | 'cyclette' | 'ellittica' | 'vogatore' | 'assaultbike'
  | 'hiit' | 'tabata' | 'liss' | 'intervalli' | 'altro'

export interface CardioSession extends BaseRecord {
  sessionId: ID | null // se collegato a un workout
  date: ISODate
  durationMin: number
  /** Quando e' cominciato e finito: e' cio' che permette di ritagliare il cuore
   *  del SOLO cardio dentro le letture di tutta la seduta. */
  startedAt?: ISODateTime
  endedAt?: ISODateTime
  avgBpm?: number
  maxBpm?: number
  calories?: number // dai watt se ci sono, se no dal battito (Keytel): vedi kcalMethod
  method?: CardioMethod
  cardioType?: CardioType
  /** Watt medi letti sul display della macchina a fine seduta. Facoltativo. */
  watt?: number
  /** Da dove vengono le kcal. Assente nei record vecchi = Keytel. */
  kcalMethod?: KcalMethod
}

/** Template cardio salvato: protocollo a intervalli o steady (countdown/cronometro), con tipo e formula zona.
 *  I campi extra sono opzionali per compatibilità con i vecchi preset (solo intervalli). */
export interface CardioPreset extends BaseRecord {
  name: string
  rounds: number
  workSec: number
  restSec: number
  cardioType?: CardioType
  method?: CardioMethod
  mode?: 'interval' | 'countdown' | 'chrono'
  targetMin?: number
}

export type Phase = 'cut' | 'bulk' | 'recomp' | 'maintenance'

/** Fase di allenamento. Impostata una volta, resta fino al cambio.
 *  endDate=null → fase attualmente in corso. Alimenta il Performance Score. */
export interface TrainingPhase extends BaseRecord {
  phase: Phase
  startDate: ISODate
  endDate: ISODate | null
  note?: string
}

export interface TemplateItem {
  exerciseId: ID
  order: number
  /**
   * Esercizi da fare in superset: stessa sigla = stessa coppia. Iniziando la
   * seduta nascono gia' uniti, invece di restare due esercizi sciolti da
   * riabbinare a mano ogni volta.
   */
  coppia?: string
}

/** Il piano applicato: da dove viene, da quando, e chi comandava prima. */
export interface PianoFonte {
  fonte: 'RS' | 'EP'
  /** Il numero dell'invio dal Cockpit: uno nuovo si propone, uno gia' applicato no. */
  n: number
  dal: ISODate
  applicato: ISODateTime
  /** Il ciclo di schede in uso, come l'hai chiamato nel Cockpit. */
  ciclo?: string
  /** In quanti giorni va fatto un giro di schede. */
  giorni?: number
  /** Da quando si contano i cicli: il giorno in cui sono cambiate le schede. */
  cicloDal?: ISODate
  /** Le settimane del ciclo, se il Cockpit le ha scritte (vedi rs/settimane.ts). */
  settimane?: SettimanePiano
  /** Passi al giorno (sola camminata) e cardio alla settimana, come li hai messi nel Cockpit. */
  movimento?: MovimentoPiano
  /** L'ultimo foglio di cui hai applicato anche i pasti delle giornate tipo (rs/pastiPiano.ts). */
  pasti?: number
  /** L'ultimo foglio di cui hai applicato anche gli alimenti doppi (rs/doppioni.ts). */
  doppioni?: number
  storia: { fonte: 'RS' | 'EP'; n: number; dal: ISODate; ciclo?: string; nota?: string }[]
}

export interface MovimentoPiano { passi: number; cardio?: { tipo: CardioType; volte: number; minuti: number } }

export type FaseSettimana = 'rientro' | 'misura' | 'base' | 'scarico' | 'pesante' | 'test'
/** Da che giorno parte la settimana 1, e la fase di ognuna; la numero 0 e' il rientro prima di quel giorno. */
export interface SettimanePiano {
  dal: ISODate; fasi: FaseSettimana[]
  /** I giorni del rientro, scheda per scheda: li' il giro non e' di una settimana. */
  rientro?: Record<string, ISODate>
  /** Come affrontare la seduta, fase per fase; `prima` = finche' il ciclo non comincia. */
  note?: Partial<Record<FaseSettimana | 'prima', string>>
}
/** Serie, ripetizioni e kg di un esercizio, una casella a settimana: «4x5@92.5», «1x3@105+3x4@95», null = non c'e'. */
export interface ProgrammaRiga {
  w: (string | null)[]
  /** Fondamentale: i kg li decide il piano, e di quanto si scende se una settimana si ripete. */
  passo?: number
  /** I kg seguono la settimana ma non si ripetono: la seconda volta, leggera, di un fondamentale. */
  guidata?: boolean
  /** Il massimo che c'e' in palestra. */
  max?: number
  /** Secondi al posto delle ripetizioni. */
  secondi?: boolean
}

/** Una riga di scheda come viaggia fra Cockpit e telefono. */
export interface RigaScheda { id: string | null; nome: string; muscolo?: string; sr: string; coppia?: string | null; programma?: ProgrammaRiga; notaPrima?: string }
export interface SchedaPiano {
  uid: string; codice: string; nome: string; tipo?: string; focus?: string; righe: RigaScheda[]
  /** Come affrontare questa seduta, scritto nel Cockpit. */
  nota?: string
  /** Il giorno della settimana in cui cade: 1 = lunedi'. */
  giorno?: number
  /** Esercizi che ci sono solo in alcune settimane; `dopo` = quanti ne ha davanti. */
  soloAlcune?: (RigaScheda & { dopo: number })[]
}

export interface PianoTenuto {
  il: ISODate
  piano?: PianoRsSalvato
  ciclo?: string
  schede: SchedaPiano[]
  /** Prescrizioni rimaste su esercizi che non stanno piu' in nessuna scheda: tornano anche loro. */
  sciolte?: { id: string; righe: string[] }[]
  /** Gli obiettivi di prima, passi e sedute: con EP li decide il piano. */
  passi?: number
  obiettivo?: Pick<User, 'cicloSedute' | 'cicloGiorni' | 'cicloInizio' | 'weeklyTarget'>
}

/** Template = struttura di una seduta (solo esercizi ordinati, nessun carico). */
export interface WorkoutTemplate extends BaseRecord {
  name: string
  type: WorkoutType
  items: TemplateItem[]
  /**
   * Seduta di solo cardio: sta in un elenco suo, non fra gli allenamenti.
   * Un template senza esercizi puo' essere sia un cardio sia un allenamento che
   * stai ancora costruendo — solo tu sai quale, quindi lo dici tu.
   */
  cardio?: boolean
  /** Scheda di un ciclo conservato: resta qui con la sua storia, ma il piano in uso non la conta. */
  fuoriPiano?: boolean
  /** I muscoli della seduta, come li hai scritti nel Cockpit: «Upper back · bicipiti». */
  focus?: string
  /** Le prescrizioni di quando era in uso (id esercizio → riga): fuori dal piano non stanno piu' nelle note. */
  prescrizioni?: Record<string, string>
  /** Le settimane, esercizio per esercizio. */
  programma?: Record<string, ProgrammaRiga>
  /** Come affrontare un esercizio finche' il ciclo a settimane non comincia (id esercizio → nota): da quel giorno non si vede piu'. */
  notePrima?: Record<string, string>
  /** Come affrontare la seduta: arriva col piano, si legge all'inizio e nel Riepilogo. */
  notaSeduta?: string
  /** La riga tua, scritta qui: nessun piano la tocca. */
  notaMia?: string
  /** Il giorno della settimana previsto: 1 = lunedi'. */
  giorno?: number
  /** Esercizi di alcune settimane soltanto (l'RDL leggero del rientro). */
  soloAlcune?: { exerciseId: string; dopo: number; sr: string; programma: ProgrammaRiga }[]
}
