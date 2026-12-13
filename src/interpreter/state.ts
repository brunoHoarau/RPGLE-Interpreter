import { setCommitmentEnabled } from './commitment';
import { SubroutineNode, ProcedureNode, PrototypeNode, DataTypeNode, FileDeclarationNode } from '../types';
import { NativeFile } from '../files';
import { Runtime } from '../runtime';
import { DefaultFormats, ISO_FORMATS } from '../datefmt';
import type { DataAreaState } from './data-areas';
import { ExecutionContext, TableDefinition, emptyContext } from '../context';
import { ProgramResolver } from '../sources';
import { CopyResolver } from '../copybooks';
import { DisplayFileDefinition } from '../screens/definition';
import { SpecialRoutine } from '../screens/protocol';

// Valeurs fournies aux sous-zones de la PSDS ; toutes facultatives
export interface JobContext {
  jobName?: string; jobUser?: string; currentUser?: string; jobNumber?: number | string; programLibrary?: string;
  programName?: string; sourceFile?: string; sourceLibrary?: string; sourceMember?: string;
}

export interface InterpreterOptions {
  // Nombre total d'itérations de boucle autorisées avant d'arrêter l'exécution
  maxIterations?: number;
  // Nombre maximal d'appels de procédure imbriqués (protège des récursions infinies)
  maxCallDepth?: number;
  // Source des programmes appelés par EXTPGM sans bouchon
  resolveProgram?: ProgramResolver;
  // Membres /COPY et /INCLUDE des programmes appelés (par défaut : sur disque, à côté de leur source)
  resolveCopy?: CopyResolver;
  // RPGPPOPT de CRTSQLRPGI pour les programmes appelés (*NONE par défaut)
  rpgppopt?: string;
  // DSPLY numérique : valeur lisible (100.5) au lieu de la présentation IBM i (10050) ; pour les tests
  readableDsply?: boolean;
  // Appelé à chaque ligne de sortie (DSPLY...), au fil de l'exécution
  onOutput?: (line: string) => void;
  // Horloge de *SYS, *JOB, %DATE()... ; les tests la figent
  clock?: () => Date;
  // Contrôle d'engagement actif implicitement (COMMIT/ROLBK, fichiers COMMIT, SQL) ; false : COMMIT/ROLBK en erreur, rien d'annulable
  commitmentControl?: boolean;
  // Contexte du job simulé, lu par la PSDS (priorité sur les variables IBMI_JOB_NAME, IBMI_JOB_USER, IBMI_JOB_NUMBER, IBMI_PGM_LIB)
  jobContext?: JobContext;
  // Fabrique de la routine SPECIAL d'un fichier écran (un simulateur par fichier) ; absente : écrans refusés
  screens?: (file: string, definition: DisplayFileDefinition, clock?: () => Date) => SpecialRoutine;
}

const DEFAULT_MAX_ITERATIONS = 1_000_000;
export const DEFAULT_MAX_CALL_DEPTH = 256;

// État d'un fichier déclaré par DCL-F dans le programme en cours
// Colonne d'une table typée lue à plat (DISK(n)) : position et taille dans l'enregistrement
export interface RecordColumn { name: string; type: DataTypeNode; offset: number; size: number }

// Membres (EXTMBR) d'un fichier : sélection courante, variable relue à chaque OPEN
export interface MemberState {
  holder: { provider: () => any[] };
  selection: import('./files/members').MemberSelection;
  variable?: string;
  table: TableDefinition;
  tableName: string;
}

export interface FileState {
  file: NativeFile;
  open: boolean;
  eof: boolean | undefined;   // undefined : inconnu (après un CHAIN non trouvé)
  found: boolean;
  equal: boolean;
  usage: FileDeclarationNode['usage'];
  table: TableDefinition;     // Table des données : deletedRows après une suppression native
  variables: Map<string, string>; // Zone → variable du programme (PREFIX), en majuscules
  realFormat: string;         // Format de la table (avant RENAME)
  name: string;               // nom du fichier en majuscules
  status: number;             // statut de la dernière opération (%STATUS(fichier), *STATUS de l'INFDS)
  infds?: string;             // INFDS(nom), en majuscules
  likefile?: string;          // LIKEFILE : modèle TEMPLATE, en majuscules
  template?: boolean;         // TEMPLATE : aucune entrée-sortie
  qualified?: boolean;        // QUALIFIED : pas de zones, format nommé fichier.format
  member?: MemberState;       // fichier à membres (EXTMBR littéral, *ALL ou variable)
  record?: { length: number; keyLoc: number; keyLength: number; columns?: RecordColumn[] };   // DISK(n) : fichier décrit par programme (enregistrement RECORD)
  commit?: { indicator?: string }; // mot-clé COMMIT[(indicateur)] du DCL-F
  committing?: boolean;       // participe à la transaction (fixé à l'OPEN)
  local?: boolean;            // DCL-F d'une procédure : pas de zones, DS résultat obligatoire
}

// Fichier écran déclaré (DCL-F WORKSTN)
export interface DisplayState {
  file: string;                    // nom du fichier, en majuscules
  definition: DisplayFileDefinition;
  routine: SpecialRoutine;
  indds?: string;                  // INDDS(nom), en majuscules
  infds?: string;                  // INFDS(nom), en majuscules
  status: number;                  // statut de la dernière opération (%STATUS(fichier), *STATUS)
  cursor?: { row: number; col: number };   // position du curseur de la dernière lecture, si fournie
  subfileCount?: number;                   // enregistrements du sous-fichier du format de la dernière lecture (absent si le format n'en a pas)
  aid: string;                     // octet AID de la dernière lecture (touche pressée)
  sfile: Map<string, string>;      // SFILE : format sous-fichier (majuscules) -> variable de rang (majuscules)
  usage: { input: boolean; output: boolean };
  opened?: boolean;                // appel O réussi, appel C encore dû
  found?: boolean;                 // %FOUND après CHAIN sur un sous-fichier
  eof?: boolean;                   // %EOF après READC
  area?: boolean[];                // indicateurs des positions sans sous-zone INDDS (index 1..99), valeur interne du fichier
}

// État de l'interpréteur, partagé par les fonctions des modules de ce dossier
export class InterpreterState {
  runtime: Runtime;
  maxIterations: number;
  maxCallDepth: number;
  iterations = 0;
  returnTypes: (DataTypeNode | undefined)[] = [];
  procedures = new Map<string, ProcedureNode>();
  prototypes = new Map<string, PrototypeNode>();
  routines: string[] = [];  // sous-routines et procédures en cours (INFDS *ROUTINE), la plus interne en dernier
  infdsFields = new Map<string, { name: string; special: string }[]>(); // DS INFDS déclarées (nom en majuscules)
  subroutines: Map<string, SubroutineNode>[] = []; // Sous-routines de la portée en cours (programme ou procédure), au sommet
  context: ExecutionContext;
  options: InterpreterOptions;
  programDepth = 0; // Niveau d'imbrication des appels de programmes source
  psds?: { name: string; fields: { name: string; special: string }[] }; // PSDS déclarée (nom en majuscules)
  programName?: string; // nom du programme appelé (source), pour la PSDS ; sinon jobContext.programName
  parmCounts: number[] = []; // %PARMS : nombre de paramètres passés, au programme puis à chaque procédure en cours
  files = new Map<string, FileState>();          // Par nom de fichier et par nom de format, en majuscules
  displays = new Map<string, DisplayState>();    // Fichiers écran, par nom de fichier et par nom de format, en majuscules
  fileFields = new Map<string, { type: DataTypeNode; file: string }>(); // Zones des fichiers, en minuscules
  lastIndicators = { eof: false, found: false, equal: false }; // %EOF, %FOUND, %EQUAL sans argument
  lastError = false;
  defaultFormats: DefaultFormats = { ...ISO_FORMATS };   // ctl-opt DATFMT et TIMFMT
  debug = false;   // ctl-opt DEBUG : les DUMP s'exécutent
  dataAreas = new Map<string, DataAreaState>();   // Data areas du programme (DTAARA), par nom de variable en minuscules
  procedureCalls: { procedure: string; args: { name: string; value: any }[] }[] = []; // Journal des appels de procédures bouchonnées
  mockCalls: { program: string; args: { name: string; value: any }[] }[] = []; // Journal des appels de bouchons
  initialValues = new Map<string, Map<string, any>>(); // Valeurs de RESET : '' globales, sinon par procédure (reset.ts)
  initialized = false; // programme initialisé par initProgram, en attente de finishProgram (callProc)
  initializing = false; // *INZSR en cours : RESET d'une globale interdit (00109) // %ERROR : dernière opération avec extenseur (E), indicateur global au programme

  constructor(context?: ExecutionContext, options: InterpreterOptions = {}) {
    this.context = context ?? emptyContext();
    this.options = options;
    this.runtime = new Runtime(this.context, options.clock, options.onOutput);
    setCommitmentEnabled(this);
    this.maxIterations = options.maxIterations ?? DEFAULT_MAX_ITERATIONS;
    this.maxCallDepth = options.maxCallDepth ?? DEFAULT_MAX_CALL_DEPTH;
  }
}
