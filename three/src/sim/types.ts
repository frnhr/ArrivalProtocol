// The contract between all parts. Everything here is plain JSON: a World can be saved as it is.
// Units: seconds of game time, map units (the map is 1000 x 560, y down), blocks of memory, credits.

export type Id = string;
export type V2 = readonly [number, number];

// ------------------------------------------------------------------ places

/** Where a node is: on a circle round a body (or round another node: a tug by a station), fixed to the ground of a body, at a point, or under way between two places. */
export type Path =
  | { t: 'orbit'; round: 'earth' | 'moon' | Id; r: number; period: number; at: number }           // at: angle (radians) at time 0; period < 0: the other way round
  | { t: 'ground'; body: 'earth' | 'moon'; at: number }                                          // turns with the body
  | { t: 'point'; p: V2 }
  | { t: 'transfer'; from: V2; to: V2; bend: number; start: number; end: number; then: Path | null }; // a curved way; `then` when it is over (null: it hits what is there, or is gone)

export type NodeKind = 'relay' | 'satellite' | 'ship' | 'station' | 'depot' | 'ground' | 'gateway' | 'interceptor';
/** What the camera shows it as. */
export type Model = 'tanker' | 'hauler' | 'longhaul' | 'tug' | 'station' | 'shuttle' | 'relay-sat' | 'weather-sat' | 'gateway-sat' | 'depot' | 'dish';

export interface Body { id: 'earth' | 'moon'; name: string; at: V2; r: number; spin: number }

// ------------------------------------------------------------------ files

/** What a file is. `program`: runs on the gateway. `driver`: gives a machine a part of its body. `data`: lines that can be read, some changed. `text`: read only. `log`: see Machine.log.
 *  `system`: arrival.sys, operator. `blob`: only size matters. */
export type FileKind = 'program' | 'driver' | 'data' | 'text' | 'system' | 'blob';
export type Part = 'engine' | 'gyro' | 'panels' | 'lights' | 'bay' | 'radio' | 'clamps' | 'camera' | 'heater';
export type Program = 'breaker' | 'copier' | 'eraser' | 'tracer' | 'decode' | 'mask' | 'bypass' | 'trail';

export interface Line { key: string; value: string; /** may be changed on the spot */ edit?: 'text' | 'number' | readonly string[] }
export interface File {
  id: Id; name: string; kind: FileKind; size: number;
  part?: Part;                     // driver
  program?: Program; v?: number;   // program and its version 1..5
  lines?: Line[]; text?: string;   // data, text
  sealed?: number;                 // level of `decode` it needs; unreadable, can be copied
  /** shown in the file's details */ date?: string; by?: string;
  inUse?: boolean;                 // cannot be deleted: operator
  /** somebody pays this for it */ worth?: number; /** broken: a copy that was cut short, 0..1 */ part_of?: number;
  /** machine it was copied from (set by the sim on every copy) */ origin?: Id;
}
export interface Folder { name: string; files: File[] }   // names like '/nav', '/sys', '/crew'

// ------------------------------------------------------------------ machines

export interface LogEntry { id: Id; at: number; from: Id | null /* node the caller came from, null: local */; text: string; mine?: boolean }
export interface Account { user: string; pass: string; /** rights: 'user' reads and copies; 'admin' everything */ rights: 'user' | 'admin' }
export type PageId = 'notice' | 'signin' | 'files' | 'helm' | 'log' | 'store' | 'board';
export interface Machine {
  id: Id; node: Id; name: string; owner: string; /** an owner's restrained colour, css */ tint: string; notice: string;
  open: boolean;                   // no sign in needed (relays, stores, notices)
  accounts: Account[];
  /** level 0-5: 0 = nobody watches. Decides how fast the trace runs over a hop and how good `mask` must be */ watch: number;
  /** level of `bypass` needed to change anything; 0 none */ lock: number;
  breakLevel: number;              // how hard the password is, 1-5
  capacity: number;                // blocks for files
  folders: Folder[]; log: LogEntry[];
  /** what its hop adds to the trace time, seconds */ depth: number;
  /** what the camera sees. Changed by commands, files and the story, never by the feed */ body: BodyState;
  down?: boolean;                  // does not answer
  /** it also shows a store or a board: a tab for each */ pages?: ('store' | 'board')[];
  /** puts missing drivers back. Not given: ships, stations and interceptors have one */ crew?: boolean;
  /** a trace that ends here sends nobody (TEST-3) */ harmless?: boolean;
  /** the trace runs but nothing shows it: it counts in Link.quiet, Link.trace stays null (the bank) */ quiet?: boolean;
  /** kept by the sim: gyro HOLD at work, no gyro any more, engine off at, drivers the crew puts back, transmitter back at */
  holding?: boolean; loose?: boolean; engineOff?: number; missing?: { file: File; folder: string; at: number }[]; upAt?: number;
}
export interface BodyState {
  model: Model; lights: boolean; panels: 'folded' | 'open'; tumble: number /* 0 still .. 1 wild */; bay: 'shut' | 'open'; engine: 0 | 1; dish: boolean /* lit while a link runs */;
  damage: number /* 0..1 */; cargo: number /* containers aboard */; dockedTo: Id | null; beside: Id | null /* a tug waiting */; lost?: 'moon' | 'burned' | 'gone';
  /** windows without light (shuttle) */ dark?: number; /** degrees: she has turned herself to this heading */ heading?: number;
}
/** What HELM offers now. Built from the drivers aboard. */
export interface Command { id: string; label: string; /** what it does or why it cannot */ note: string; ok: boolean; part: Part }

// ------------------------------------------------------------------ the player

export interface Gateway {
  node: Id; memory: File[]; blocks: number;   // room in memory
  cpu: number;                                // units per second shared by everything that runs, 1 at the start
  dish: number;                               // blocks per second at one hop, 1 at the start
  propellant: number /* burns left */; radar: boolean; router: boolean; upgrades: string[];
}
export interface Key { machine: Id; user: string; pass: string }

/** Something that runs. Progress 0..1. Each takes its share of the processor (copy and upload: of the link instead). */
export type Task =
  | { t: 'break'; machine: Id; user: string; letters: string /* '_' where unknown */; program: Id }
  | { t: 'copy'; machine: Id; file: Id; program: Id }            // to the gateway
  | { t: 'upload'; machine: Id; file: Id; folder: string; program: Id }
  | { t: 'delete'; machine: Id | null /* null: own memory */; file: Id; program: Id }
  | { t: 'wipe'; machine: Id; entry: Id; program: Id }           // a log line
  | { t: 'decode'; machine: Id | null; file: Id; program: Id }
  | { t: 'mask' | 'bypass'; machine: Id; program: Id };          // stay on until the link ends or they are stopped; bypass counts up to 1 before it holds
export type Running = Task & { id: Id; progress: number; share: number /* 1 normal, 2 high, 0 paused */; left: number /* seconds at this speed */; held?: boolean };

export interface Link {
  route: Id[];                     // nodes, gateway first, target last
  up: number;                      // hops dialled so far; all of them: connected
  dialling: number;                // 0..1 of the next hop
  machine: Id; page: PageId; /** the link hangs: a hop has set, seconds left to patch it with another relay */ hanging: { hop: number; left: number } | null; folder: string | null; openFile: Id | null;
  user: string | null; rights: 'none' | 'user' | 'admin';
  /** seconds since the trace began, null: nobody is looking */ trace: number | null; traceTime: number;
  masked: number;                  // seconds of cover left
  /** kept by the sim: something forbidden was done; our log line on each hop, by route index; the trace nobody shows */
  acted?: boolean; entries?: (Id | null)[]; quiet?: number;
}
/** Somebody walking back along old log lines, after the link has ended. */
export interface Trail { id: Id; machine: Id /* where it began */; /** left as '[line removed]': read later */ faint: boolean; route: Id[]; entries: (Id | null)[] /* our log line on each hop from the gateway side */; at: number /* index they are at now */; next: number /* time of the next step */; }
export interface Hunt { arrival: number; from: V2; start: number; found: string }

export type Want =
  | { t: 'have'; file: string /* name */; from: Id }                // send it with the reply
  | { t: 'gone'; machine: Id; file: string }
  | { t: 'present'; machine: Id; file: string }
  | { t: 'line'; machine: Id; file: string; key: string; value: string }
  | { t: 'body'; machine: Id; key: keyof BodyState; value: string | number | boolean | null }
  | { t: 'told'; key: string; value: string; ask: string }         // an answer chosen or typed in the reply
  | { t: 'flag'; flag: string; what: string };
export interface Contract {
  id: Id; title: string; from: string; pay: number; rating: number; brief: string /* 2-5 short lines */; wants: Want[]; /** what each want is called in the pane, same order */ words: string[];
  /** seconds you have once it is taken (only then `until` is set) */ time?: number; until: number | null; needs: number /* rating points to take it */; haggled?: boolean; gives?: { files?: File[]; keys?: Key[] }; story?: string; state: 'offered' | 'taken' | 'done' | 'failed' | 'gone'; advance?: number;
  /** nodes to mark on the map */ places: Id[];
}
export interface Mail { id: Id; at: number; from: string; subject: string; text: string; read: boolean; files?: File[]; replies?: { id: string; text: string }[]; answered?: string }
export interface News { at: number; text: string }

export interface World {
  v: 1; seed: number; rng: number; now: number /* seconds; 0 = 2093-06-11 05:40 */; speed: 0 | 1 | 8 | 60;
  name: string; credits: number; debt: number; rating: number; // points; names and steps in balance.ts
  lastRoute: Id[]; copies: { machine: Id; at: number; world: string /* the World as JSON at that time */ }[]; // operator.bak
  bodies: Body[]; nodes: Node[]; machines: Machine[];
  gateway: Gateway; keys: Key[]; running: Running[]; link: Link | null; plan: Id[] /* the route being built, gateway first */; trails: Trail[]; hunt: Hunt | null;
  contracts: Contract[]; mail: Mail[]; news: News[]; /** what the camera and the news still have to answer */ later: { at: number; e: Event }[]; log: { at: number; text: string; tone: 'plain' | 'good' | 'bad' }[];
  flags: Record<string, number | string | boolean>; ending: 'send' | 'erase' | 'leave' | 'taken' | null; nextId: number;
}
export interface Node { id: Id; kind: NodeKind; name: string; path: Path; /** on the map at all */ known: boolean; /** an account here doubles its depth */ mine?: boolean }

// ------------------------------------------------------------------ what the player can do

export type Action =
  | { t: 'speed'; speed: World['speed'] }
  | { t: 'plan'; route: Id[] } | { t: 'auto'; to: Id; /** 'short' or 'deep' (longest trace) */ how?: 'short' | 'deep' }
  | { t: 'connect' } | { t: 'hangup' } | { t: 'patch'; relay: Id } | { t: 'last' }
  | { t: 'sell'; file: Id } | { t: 'pay'; amount: number } | { t: 'haggle'; contract: Id }
  | { t: 'page'; page: PageId } | { t: 'folder'; folder: string } | { t: 'open'; file: Id | null }
  | { t: 'signin'; user: string; pass: string }
  /** a program dropped on something. `on` is a password line, a file, a log line, the machine itself (mask, bypass, tracer, trail) */
  | { t: 'use'; program: Id; on: { t: 'password'; user: string } | { t: 'file'; where: Id | null; file: Id } | { t: 'entry'; entry: Id } | { t: 'machine' } }
  | { t: 'copy'; file: Id } | { t: 'upload'; file: Id; folder: string }
  | { t: 'edit'; where: Id | null; file: Id; key: string; value: string }
  | { t: 'command'; id: string }
  | { t: 'share'; task: Id; share: number } | { t: 'stop'; task: Id }
  | { t: 'take'; contract: Id } | { t: 'drop'; contract: Id } | { t: 'send'; contract: Id; told?: Record<string, string> } | { t: 'read'; mail: Id } | { t: 'reply'; mail: Id; reply: string } | { t: 'save-file'; mail: Id; file: Id }
  | { t: 'buy'; item: string } | { t: 'burn' } | { t: 'order'; from: number; to: number } /* memory order */;

export type Event =
  | { t: 'hop'; n: number; of: number } | { t: 'connected'; machine: Id } | { t: 'link-lost'; why: 'shadow' | 'traced' | 'down'; at: Id } | { t: 'hung-up'; /** seconds of trace that were left, null: nobody was looking */ left: number | null; lineLeft: boolean } | { t: 'hanging'; hop: number } | { t: 'patched'; /** seconds of the trace it cost */ cost?: number } | { t: 'noticed'; at: 0.5 | 0.25 }
  | { t: 'letter'; n: number } | { t: 'opened'; machine: Id } | { t: 'denied' } | { t: 'trace'; machine: Id } | { t: 'done'; task: Running } | { t: 'stopped'; task: Running; why: string }
  | { t: 'body'; machine: Id; key: keyof BodyState } | { t: 'command'; machine: Id; id: string } | { t: 'edited'; file: string }
  | { t: 'located'; how: 'trace' | 'trail' } | { t: 'trail'; at: Id } | { t: 'trail-cold' } | { t: 'arrived' } | { t: 'moved'; to: Id }
  | { t: 'mail'; mail: Id } | { t: 'contract'; contract: Id; state: Contract['state'] } | { t: 'news'; text: string } | { t: 'bought'; item: string } | { t: 'sold'; file: string; for: number } | { t: 'story'; id: string } | { t: 'ending'; which: NonNullable<World['ending']> };

export interface Sight { ok: boolean; /** seconds until it changes */ left: number; blocked?: 'earth' | 'moon' }
export interface RouteInfo { hops: (Sight & { from: Id; to: Id; delay: number /* light, seconds */ })[]; ok: boolean; left: number; /** what is really left: shorter where they still look for you */ traceTime: number; /** without that */ full?: number; /** they still look for you: seconds of the trace gone already, and until they stop */ awake?: { gone: number; calm: number }; speed: number; delay: number }
export interface Item { id: string; name: string; what: string; price: number; rating: number; kind: 'program' | 'hardware'; file?: File; has?: boolean }

/** src/sim/index.ts exports these, all pure except `step` and `act`, which change the world they are given and return what happened. */
export interface Sim {
  create(seed: number, name: string): World;
  step(w: World, dt: number): Event[];                        // dt in game seconds; the caller has already applied the speed
  act(w: World, a: Action): Event[];
  why(w: World, a: Action): string | null;                    // null: allowed. Otherwise a short reason, shown on hover
  place(w: World, node: Id, at?: number): V2;
  sight(w: World, a: Id, b: Id, at?: number): Sight;
  route(w: World, nodes: readonly Id[]): RouteInfo;
  commands(w: World, m: Machine): Command[];
  store(w: World): Item[];
  met(w: World, c: Contract): boolean[];                      // per want
  used(w: World): number;                                     // blocks in memory
  machine(w: World, id: Id): Machine | undefined;
  date(w: World, at?: number): string;                        // '2093-06-11 05:40:12'
}
/** The story hooks into the sim here: src/story/index.ts. Called by create, step and act. */
export interface Story {
  seed(w: World): void;                                       // bodies, nodes, machines, gateway, first mail and contracts
  after(w: World, events: readonly Event[]): Event[];         // reacts: next contracts, mail, news, scripted turns
  tick(w: World, dt: number): Event[];                        // timed things, generated contracts
  items: Item[];
}
