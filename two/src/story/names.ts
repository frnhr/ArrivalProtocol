export type Hand = readonly [name: string, job: string];

/** The six who start the first watch. */
export const TEAM: readonly Hand[] = [
  ['OKAFOR, N.', 'rigger'],
  ['LINDQVIST, J.', 'pilot'],
  ['TERAOKA, M.', 'medic'],
  ['VARGA, S.', 'electrician'],
  ['HADDAD, R.', 'structures'],
  ['WHELAN, C.', 'loadmaster'],
];

/** The manifests of the first watch, as filed at departure. */
export const MANIFESTS = {
  kestrel: [
    ['MORROW, E.', 'deckhand'],
    ['HALVORSEN, T.', 'engineer'],
    ['ADEYEMI, K.', 'master'],
    ['PETROSYAN, A.', 'deckhand'],
  ],
  'anna-merrill': [
    ['BRANNIGAN, P.', 'loader'],
    ['CASTELLANOS, R.', 'second engineer'],
    ['NAKAGAWA, H.', 'mate'],
    ['DUBOIS, L.', 'loader'],
    ['ERIKSEN, O.', 'master'],
    ['MBEKI, T.', 'assayer'],
    ['SORENSEN, V.', 'signals'],
  ],
  tallow: [
    ['RAHMAN, F.', 'surgeon'],
    ['KOWALCZYK, B.', 'nurse'],
    ['ITO, S.', 'patient'],
    ['FERREIRA, D.', 'orderly'],
    ['GALLAGHER, M.', 'patient'],
    ['NOVAK, V.', 'plant technician'],
    ['TURNBULL, W.', 'master'],
    ['SINGH, G.', 'nurse'],
    ['ALVAREZ, C.', 'pharmacist'],
    ['OYELARAN, B.', 'orderly'],
  ],
  threshold: [
    ['MARCHETTI, G.', 'arrivals clerk'],
    ['OYELARAN, B.', 'quarantine physician'],
    ['STRAND, K.', 'plant engineer'],
    ['DELACROIX, V.', 'dock officer'],
    ['YUSUPOV, R.', 'signals'],
    ['PEREIRA, J.', 'steward'],
  ],
} satisfies Record<string, readonly Hand[]>;

/** For later watches, and for new hands. */
export const POOL: readonly string[] = [
  'ABERNATHY, J.', 'AMARI, L.', 'ANDERSSON, P.', 'BAKER, D.', 'BAPTISTE, R.', 'BELOV, N.', 'BHATT, S.', 'CARVALHO, M.', 'CHEN, W.', 'CROWE, A.',
  'DA SILVA, E.', 'DEMIR, O.', 'DIALLO, M.', 'DRISCOLL, K.', 'EKLUND, V.', 'FAROUK, H.', 'FISCHER, G.', 'FONTAINE, C.', 'GARCIA, T.', 'GRANT, L.',
  'HASSAN, Y.', 'HOLM, B.', 'IBRAHIM, Z.', 'IVANOVA, K.', 'JANSEN, F.', 'JOHAL, P.', 'KAMARA, S.', 'KELLER, U.', 'KIM, D.', 'KOROMA, A.',
  'LARSEN, H.', 'LE, Q.', 'MACLEOD, I.', 'MARTINS, B.', 'MENSAH, E.', 'MOREAU, J.', 'NGUYEN, T.', 'NIEMI, A.', "O'DWYER, F.", 'OLIVEIRA, G.',
  'PARK, H.', 'POPESCU, M.', 'QUINN, R.', 'REYES, J.', 'ROSSI, D.', 'SANTOS, V.', 'SATO, K.', 'SCHREIBER, N.', 'TANAKA, Y.', 'TOURE, I.',
  'URBAN, Z.', 'VAN WYK, P.', 'VOLKOV, S.', 'WALSH, E.', 'WEISS, R.', 'WRIGHT, O.', 'XU, L.', 'YILMAZ, C.', 'ZAMAN, N.', 'ZIELINSKI, W.',
];
export const JOBS: readonly string[] = ['deckhand', 'engineer', 'mate', 'loader', 'pilot', 'electrician', 'medic', 'rigger', 'plant technician', 'signals'];
