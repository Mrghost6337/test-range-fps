// weapondata.js — datagedreven wapendefinities: stats, ballistiek, recoil, blockout-model (onderdelen + sockets),
// kanaal-koppelingen voor bewegende delen en de volledige animatieset (clips met events). Alle namen zijn verzonnen.
//
// Socket-afspraken (voor latere echte modellen):  grip, support, magBase, magwellBelow, slideRear, chargingHandle,
// boltHandle, pump, muzzle, eject, sight, turret, pin.   Bones: weaponRoot > slide|bolt|mag|trigger|hammer|selector|...
// Animation events: mech:<geluid>, magHand, magStow, magNew, magGun, magDrop, eject, chamber, slideRelease, ammoIn, ...

const PI = Math.PI;
const POUCH = [-0.2, -0.37, -0.22, 0.3, 0, -0.4];
const POUCH_LOW = [-0.18, -0.55, -0.05, 0.6, 0, 0];
/** Hand-oriëntatie uit basisvectoren: X = palmzijde-as, Y = greep-as. */
export const B = (x, y) => ({ b: [x, y] });
const SUPPORT_B = B([0, 1, 0], [0, 0, -1]);    // onder een handguard, vingers rechts omhoog
const OVER_B = B([0, -1, 0], [0, 0, 1]);       // bovenhands (slide/handle), vingers rechts omlaag

// ======================================================================== PISTOOL
// zijprofielen (z, y) van het pistool, in modelruimte; slide relatief aan zijn pivot
const PISTOL_FRAME = [[-0.166, 0.084], [-0.166, 0.06], [-0.158, 0.055], [-0.108, 0.054], ['q', -0.107, 0.022, -0.09, 0.019], [-0.045, 0.018], [-0.031, 0.022],
  ['q', -0.02, -0.02, -0.008, -0.056], [0.046, -0.044], ['q', 0.034, 0.01, 0.018, 0.06], ['q', 0.03, 0.066, 0.052, 0.078], [0.052, 0.083], [0.034, 0.086], [0.0, 0.084]];
const PISTOL_GUARD = [[-0.034, 0.028], [-0.093, 0.025], ['q', -0.1, 0.026, -0.1, 0.04], [-0.098, 0.05], [-0.035, 0.052]];
const PISTOL_SLIDE = [[0.076, -0.017], [0.076, 0.011], [0.071, 0.017], [-0.122, 0.017], [-0.137, 0.011], [-0.141, 0.004], [-0.141, -0.017]];
const pistolModel = {
  groups: {
    slide: { pivot: [0, 0.098, -0.045] }, trigger: { pivot: [0, 0.052, -0.04] }, hammer: { pivot: [0, 0.084, 0.047] },
    mag: { pivot: [0, -0.052, 0.012], rot: [-0.3, 0, 0] }, slideStop: { pivot: [-0.0155, 0.078, -0.02] },
  },
  parts: [
    // frame: één uitgetrokken silhouet (stofkap, open trekkerbeugel, schuine greep, beavertail)
    ['root', 'ex', { w: 0.028, bev: 0.0022, pts: PISTOL_FRAME, holes: [PISTOL_GUARD] }, [0, 0, 0], [0, 0, 0], 'poly'],
    // greeppanelen met stippling (greep is dikker dan de frame) + backstrap
    ['root', 'rb', [0.0336, 0.094, 0.05, 0.009], [0, 0.0, 0.006], [-0.3, 0, 0], 'polyGrip'],
    ['root', 'rb', [0.031, 0.05, 0.02, 0.008], [0, 0.002, 0.028], [-0.3, 0, 0], 'polyGrip'],
    ['root', 'rb', [0.0315, 0.012, 0.042, 0.004], [0, -0.05, 0.022], [-0.3, 0, 0], 'poly'], // magwell-flare
    // onderrail met dwarsgroeven
    ['root', 'rb', [0.024, 0.006, 0.07, 0.0015], [0, 0.0525, -0.13], [0, 0, 0], 'poly'],
    ...[0, 1, 2].map((i) => ['root', 'b', [0.0245, 0.0035, 0.004], [0, 0.0505, -0.11 - i * 0.014], [0, 0, 0], 'dark']),
    ['root', 'b', [0.006, 0.012, 0.012], [-0.0165, 0.06, -0.012], [0, 0, 0], 'dark'], // magazijnknop
    ['root', 'b', [0.004, 0.004, 0.018], [-0.0148, 0.07, -0.06], [0, 0, 0], 'dark'], // demontagehendel
    ['root', 'cx', [0.0022, 0.0295], [0, 0.064, -0.074], [0, 0, 0], 'steel'], // pen
    ['root', 'cx', [0.0022, 0.0295], [0, 0.066, 0.016], [0, 0, 0], 'steel'],
    // slide: profiel met schuine neus en afgeronde randen
    ['slide', 'ex', { w: 0.03, bev: 0.0028, pts: PISTOL_SLIDE }, [0, 0, 0], [0, 0, 0], 'blued'],
    // serrations achter (8) en voor (5)
    ...Array.from({ length: 8 }, (_, i) => ['slide', 'b', [0.0306, 0.021, 0.0014], [0, -0.002, 0.042 + i * 0.0038], [0, 0, 0], 'dark']),
    ...Array.from({ length: 5 }, (_, i) => ['slide', 'b', [0.0306, 0.019, 0.0014], [0, -0.003, -0.104 - i * 0.0038], [0, 0, 0], 'dark']),
    ['slide', 'b', [0.0018, 0.0165, 0.042], [0.0145, 0.004, -0.012], [0, 0, 0], 'dark'], // ejection port
    ['slide', 'rb', [0.016, 0.012, 0.04, 0.003], [0, 0.009, -0.012], [0, 0, 0], 'steel'], // loopkamer zichtbaar in de port
    ['slide', 'b', [0.0016, 0.004, 0.02], [0.0155, 0.007, 0.012], [0, 0, 0], 'steel'], // extractor
    ['slide', 'la', [[0.0072, -0.13], [0.0072, -0.142], [0.0064, -0.1425], [0.0044, -0.142], [0.0044, -0.13]], [0, -0.003, 0], [0, 0, 0], 'steel'], // loopmonding
    ['slide', 'cz', [0.0043, 0.004], [0, -0.003, -0.141], [0, 0, 0], 'dark'], // boring
    ['slide', 'rb', [0.0055, 0.006, 0.011, 0.0018], [0, 0.0195, -0.128], [0, 0, 0], 'dark'], // korrel
    ['slide', 'b', [0.0028, 0.0028, 0.0015], [0, 0.0215, -0.1336], [0, 0, 0], 'orange'], // korrel-stip
    ['slide', 'ex', { w: 0.025, bev: 0.0012, pts: [[0.074, 0.016], [0.074, 0.025], [0.066, 0.025], [0.058, 0.018], [0.058, 0.016]] }, [0, 0, 0], [0, 0, 0], 'dark'], // keep
    ['slide', 'b', [0.0025, 0.0025, 0.002], [-0.0075, 0.021, 0.058], [0, 0, 0], 'dot'], ['slide', 'b', [0.0025, 0.0025, 0.002], [0.0075, 0.021, 0.058], [0, 0, 0], 'dot'],
    ['slide', 'cz', [0.0046, 0.014], [0.005, -0.002, -0.012], [0, 0, 0], 'brass'], // patroon in kamer (press-check)
    ['trigger', 'ex', { w: 0.0065, bev: 0.0008, pts: [[0.003, 0.0], [-0.003, 0.0], ['q', -0.009, -0.012, -0.004, -0.024], [0.0005, -0.024], ['q', -0.004, -0.012, 0.003, 0.0]] }, [0, 0, 0], [0, 0, 0], 'dark'],
    ['trigger', 'b', [0.0018, 0.008, 0.002], [0, -0.012, -0.0045], [0.15, 0, 0], 'steel'], // trekkerveiligheid
    ['hammer', 'ex', { w: 0.008, bev: 0.0008, pts: [[-0.004, 0.0], [0.004, 0.0], [0.006, 0.016], ['q', 0.007, 0.024, 0.0, 0.023], [-0.003, 0.012]] }, [0, 0, 0], [0, 0, 0], 'blued'],
    ['slideStop', 'rb', [0.004, 0.007, 0.022, 0.0015], [0, 0, 0], [0, 0, 0], 'dark'],
    // magazijn: staal met kunststof bodemplaat en zichtbare patronen bovenin
    ['mag', 'rb', [0.0225, 0.122, 0.031, 0.003], [0, 0.058, -0.002], [0, 0, 0], 'dark'],
    ['mag', 'rb', [0.0285, 0.013, 0.041, 0.004], [0, -0.004, 0.0], [0, 0, 0], 'poly'],
    ...[0, 1, 2].map((i) => ['mag', 'cx', [0.0016, 0.0228], [0, 0.03 + i * 0.022, 0.008], [0, 0, 0], 'steel']), // kijkgaatjes
    ['mag', 'cz', [0.0045, 0.016], [0.002, 0.118, -0.006], [0, 0, 0], 'brass'],
    ['mag', 'cz', [0.0045, 0.016], [-0.003, 0.111, -0.006], [0, 0, 0], 'brass'],
    ['mag', 'cz', [0.0034, 0.004, 0.0016], [0.002, 0.118, -0.016], [0, 0, 0], 'copper'],
  ],
  sockets: {
    grip: { g: 'root', p: [0, -0.004, 0.006], r: [-0.3, 0, 0] },
    support: { g: 'root', p: [-0.006, -0.018, -0.006], r: [-0.3, 0.05, 0], curl: 1 },
    magBase: { g: 'mag', p: [0, 0.006, 0], r: [0, 0, 0], curl: 0.85 },
    slideRear: { g: 'slide', p: [0, 0.008, 0.056], ...OVER_B, curl: 0.7 },
    muzzle: { g: 'slide', p: [0, 0, -0.152] }, eject: { g: 'slide', p: [0.018, 0.008, -0.012] },
    sight: { g: 'root', p: [0, 0.1205, 0.03] },
  },
  magTravel: 0.14, magDir: 'mag',
};
// kanalen → onderdelen
const pistolChannels = {
  slide: ['slide', 'p', 'z', 0.034], hammer: ['hammer', 'r', 'x', 0.95], trigger: ['trigger', 'r', 'x', 0.35],
  mag: ['mag', 'p', 'magdir', 0.14], slideStop: ['slideStop', 'p', 'y', 0.004],
};
const wz = (...k) => k; // leesbaarheid: [t, px,py,pz, rx,ry,rz]
const pistolClips = {
  drawFirst: {
    dur: 1.75,
    w: [wz(0, 0.06, -0.34, 0.12, -1.25, 0.45, 0.7), wz(0.32, 0.02, -0.07, 0.03, -0.25, 0.15, 0.2), wz(0.5, -0.035, 0.012, 0.02, 0.06, 0.38, 0.42),
      wz(0.98, -0.04, 0.018, 0.02, 0.06, 0.42, 0.45), wz(1.25, -0.015, 0.004, 0.006, 0.01, 0.08, 0.06), wz(1.75, 0, 0, 0, 0, 0, 0)],
    lh: [[0, POUCH_LOW], [0.38, 'support'], [0.56, 'slideRear'], [0.98, 'slideRear'], [1.18, 'support'], [1.75, 'support']],
    ch: { slide: [[0, 0], [0.62, 0], [0.74, 0.42], [0.9, 0.42], [0.97, 0]] },
    ev: [[0, 'mech', 'cloth'], [0.62, 'mech', 'magTap'], [0.97, 'mech', 'slideFwd'], [1.3, 'mech', 'cloth']],
  },
  draw: {
    dur: 0.46, w: [wz(0, 0.05, -0.3, 0.08, -1.0, 0.3, 0.5), wz(0.3, 0, 0.012, 0, 0.06, 0, 0), wz(0.46, 0, 0, 0, 0, 0, 0)],
    lh: [[0, POUCH_LOW], [0.22, 'support'], [0.46, 'support']], ev: [[0, 'mech', 'cloth']],
  },
  holster: { dur: 0.34, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.34, 0.05, -0.32, 0.08, -1.0, 0.3, 0.5)], lh: [[0, 'support'], [0.18, POUCH_LOW], [0.34, POUCH_LOW]], ev: [[0, 'mech', 'cloth']] },
  reloadTac: {
    dur: 1.75,
    w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.22, -0.055, 0.075, 0.06, 0.36, 0.25, 0.48), wz(0.55, -0.06, 0.08, 0.06, 0.4, 0.26, 0.52), wz(0.9, -0.06, 0.072, 0.06, 0.44, 0.26, 0.52),
      wz(1.03, -0.06, 0.09, 0.06, 0.36, 0.26, 0.5), wz(1.13, -0.06, 0.076, 0.06, 0.4, 0.26, 0.5), wz(1.45, -0.004, 0.006, 0.002, 0.03, 0.04, 0.06), wz(1.75, 0, 0, 0, 0, 0, 0)],
    lh: [[0, 'support'], [0.26, 'support'], [0.4, 'magBase'], [0.62, POUCH], [0.8, POUCH], [0.94, 'magwellBelow'], [1.03, 'magBase'], [1.1, 'magBase'], [1.32, 'support'], [1.75, 'support']],
    ch: { mag: [[0, 0], [0.28, 0], [0.38, 0.42], [0.94, 0.6], [1.02, 0]] },
    ev: [[0.27, 'mech', 'magOut'], [0.4, 'magHand'], [0.66, 'magStow'], [0.66, 'mech', 'cloth'], [0.76, 'magNew'], [0.94, 'magGun'], [1.01, 'mech', 'magIn'], [1.01, 'ammoIn']],
  },
  reloadEmpty: {
    dur: 2.0,
    w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.2, -0.055, 0.08, 0.06, 0.38, 0.25, 0.5), wz(0.55, -0.06, 0.08, 0.06, 0.42, 0.26, 0.52), wz(0.88, -0.06, 0.072, 0.06, 0.45, 0.26, 0.52),
      wz(1, -0.06, 0.09, 0.06, 0.36, 0.26, 0.5), wz(1.12, -0.06, 0.076, 0.06, 0.38, 0.26, 0.48), wz(1.32, -0.01, 0.01, 0.006, 0.06, 0.08, 0.12),
      wz(1.4, -0.01, 0.022, 0.012, 0.16, 0.08, 0.1), wz(1.55, -0.004, 0.004, 0.004, 0.02, 0.02, 0.03), wz(2, 0, 0, 0, 0, 0, 0)],
    lh: [[0, 'support'], [0.22, 'support'], [0.48, POUCH], [0.7, POUCH], [0.88, 'magwellBelow'], [0.98, 'magBase'], [1.06, 'magBase'], [1.3, 'support'], [2.0, 'support']],
    ch: { mag: [[0, 0], [0.2, 0], [0.3, 0.55], [0.88, 0.6], [0.97, 0]] },
    ev: [[0.2, 'mech', 'magOut'], [0.3, 'magDrop'], [0.52, 'mech', 'cloth'], [0.62, 'magNew'], [0.88, 'magGun'], [0.96, 'mech', 'magIn'], [0.96, 'ammoIn'], [1.36, 'slideRelease']],
  },
  inspect: {
    dur: 3.7,
    w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.45, -0.07, 0.035, 0.05, 0.12, 1.05, 0.38), wz(1.05, -0.075, 0.04, 0.05, 0.18, 1.12, 0.42),
      wz(1.5, -0.05, 0.025, 0.05, -0.12, -0.95, -0.42), wz(2.05, -0.05, 0.03, 0.05, -0.16, -1.02, -0.46),
      wz(2.4, -0.035, 0.012, 0.02, 0.06, 0.42, 0.42), wz(2.95, -0.04, 0.016, 0.02, 0.06, 0.45, 0.45), wz(3.25, -0.01, 0.02, 0.0, 0.25, 0.06, 0.06), wz(3.7, 0, 0, 0, 0, 0, 0)],
    lh: [[0, 'support'], [0.25, 'support'], [0.45, POUCH_LOW], [2.1, POUCH_LOW], [2.38, 'slideRear'], [2.95, 'slideRear'], [3.2, 'support'], [3.7, 'support']],
    ch: { slide: [[0, 0], [2.45, 0], [2.56, 0.45], [2.85, 0.45], [2.92, 0]] },
    ev: [[0.05, 'mech', 'cloth'], [1.3, 'mech', 'cloth'], [2.47, 'mech', 'magTap'], [2.92, 'mech', 'slideFwd'], [3.2, 'mech', 'cloth']],
  },
  melee: { dur: 0.55, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.1, 0.02, 0.03, 0.04, 0.3, 0.2, 0.3), wz(0.2, -0.02, -0.01, -0.15, -0.2, -0.1, -0.2), wz(0.55, 0, 0, 0, 0, 0, 0)], ev: [[0.18, 'meleeHit', 30]] },
};

// ======================================================================== SNIPER (bolt-action)
// zijprofielen (z, y) van het sluipschuttersgeweer
const SNIPER_STOCK = [[-0.6, 0.019], [-0.6, -0.008], ['q', -0.598, -0.024, -0.58, -0.025], [-0.07, -0.027], [-0.07, -0.024], [-0.004, -0.024],
  ['q', 0.004, -0.06, 0.024, -0.088], [0.056, -0.083], ['q', 0.048, -0.05, 0.075, -0.035], [0.29, -0.092], [0.35, -0.096], [0.35, 0.034],
  [0.135, 0.034], ['q', 0.1, 0.036, 0.085, 0.02], [0.04, 0.02], [-0.6, 0.019]];
const SNIPER_GUARD_O = [[-0.074, -0.024], ['q', -0.076, -0.058, -0.05, -0.058], [-0.008, -0.056], ['q', 0.006, -0.05, 0.0, -0.024]];
const SNIPER_GUARD_I = [[-0.066, -0.027], ['q', -0.066, -0.051, -0.048, -0.051], [-0.01, -0.049], ['q', -0.005, -0.044, -0.007, -0.027]];
const SNIPER_SCOPE = [[0.0001, -0.335], [0.0245, -0.335], [0.0248, -0.3], [0.0228, -0.285], [0.0158, -0.245], [0.0158, -0.13], [0.017, -0.13], [0.017, -0.09], [0.0158, -0.09],
  [0.0158, 0.03], [0.0176, 0.042], [0.021, 0.066], [0.0216, 0.108], [0.0205, 0.118], [0.0001, 0.118]];
const sniperModel = {
  groups: { bolt: { pivot: [0, 0.035, -0.04] }, mag: { pivot: [0, -0.03, -0.11] }, trigger: { pivot: [0, -0.024, -0.03] }, turret: { pivot: [0, 0.13, -0.11] }, bipod: { pivot: [0, -0.02, -0.42] } },
  parts: [
    // kolf: één doorlopend profiel (kolf, pistoolgreep, vrijzwevend voorhout) + verstelbaar wangstuk
    ['root', 'ex', { w: 0.046, bev: 0.007, pts: SNIPER_STOCK }, [0, 0, 0], [0, 0, 0], 'polyTan'],
    ['root', 'rb', [0.0475, 0.05, 0.05, 0.012], [0, -0.05, 0.03], [-0.4, 0, 0], 'tanGrip'], // stippling op de greep
    ['root', 'rb', [0.036, 0.022, 0.15, 0.008], [0, 0.058, 0.215], [0, 0, 0], 'polyTan'], // wangstuk
    ['root', 'cy', [0.003, 0.03], [0, 0.038, 0.17], [0, 0, 0], 'steel'], ['root', 'cy', [0.003, 0.03], [0, 0.038, 0.26], [0, 0, 0], 'steel'],
    ['root', 'rb', [0.049, 0.135, 0.024, 0.009], [0, -0.028, 0.362], [0, 0, 0], 'rubber'], // kolfplaat
    ['root', 'rb', [0.03, 0.012, 0.05, 0.004], [0, -0.09, 0.3], [0.17, 0, 0], 'dark'], // monopod-aanzet
    ...[0, 1, 2, 3].map((i) => ['root', 'b', [0.047, 0.008, 0.026], [0, -0.004, -0.33 - i * 0.065], [0, 0, 0], 'dark']), // ventilatie-sleuven voorhout
    ['root', 'ex', { w: 0.012, bev: 0.0015, pts: SNIPER_GUARD_O, holes: [SNIPER_GUARD_I] }, [0, 0, 0], [0, 0, 0], 'dark'], // trekkerbeugel
    // systeemkast, rail, loop (staal)
    ['root', 'la', [[0.0001, 0.03], [0.016, 0.03], [0.018, 0.02], [0.018, -0.22], [0.0001, -0.22]], [0, 0.035, 0], [0, 0, 0], 'blued'],
    ['root', 'rb', [0.03, 0.012, 0.05, 0.003], [0, 0.0225, 0.0], [0, 0, 0], 'blued'], // achterste tang
    ['root', 'rail', [0.25, 0.022], [0, 0.054, -0.1], [0, 0, 0], 'dark'],
    ['root', 'b', [0.0018, 0.017, 0.064], [0.0178, 0.04, -0.07], [0, 0, 0], 'dark'], // ejection port
    ['root', 'la', [[0.0001, -0.22], [0.0135, -0.22], [0.0128, -0.26], [0.0106, -0.6], [0.0099, -0.72], [0.0001, -0.72]], [0, 0.035, 0], [0, 0, 0], 'blued'],
    ['root', 'la', [[0.0001, -0.715], [0.0138, -0.715], [0.0142, -0.72], [0.0142, -0.778], [0.013, -0.782], [0.0001, -0.782]], [0, 0.035, 0], [0, 0, 0], 'parkerized'], // mondingsrem
    ...[0, 1, 2].map((i) => ['root', 'b', [0.0292, 0.012, 0.009], [0, 0.035, -0.732 - i * 0.016], [0, 0, 0], 'dark']), // poorten
    ['root', 'cz', [0.0045, 0.004], [0, 0.035, -0.783], [0, 0, 0], 'dark'],
    // kijker: rotatieprofiel (objectief-bel, buis, oculair) + ringen + turrets
    ['root', 'la', SNIPER_SCOPE, [0, 0.105, 0], [0, 0, 0], 'dark'],
    ['root', 'cz', [0.0228, 0.002], [0, 0.105, -0.336], [0, 0, 0], 'lens'], ['root', 'cz', [0.019, 0.002], [0, 0.105, 0.119], [0, 0, 0], 'lens'],
    ...[-0.19, -0.01].flatMap((z) => [['root', 't', [0.0172, 0.0035], [0, 0.105, z], [0, 0, 0], 'dark'], ['root', 'rb', [0.016, 0.03, 0.022, 0.003], [0, 0.074, z], [0, 0, 0], 'dark'], ['root', 'cx', [0.0025, 0.03], [0, 0.068, z], [0, 0, 0], 'steel']]),
    ['root', 'rb', [0.036, 0.034, 0.05, 0.008], [0, 0.105, -0.11], [0, 0, 0], 'dark'], // turret-zadel
    ['root', 'cx', [0.012, 0.02], [0.026, 0.105, -0.11], [0, 0, 0], 'dark'], // parallax-turret
    ['root', 'cx', [0.0125, 0.004], [0.037, 0.105, -0.11], [0, 0, 0], 'steel'],
    ['turret', 'cy', [0.0125, 0.02, 0.0125, 30], [0, 0, 0], [0, 0, 0], 'dark'], ['turret', 'b', [0.003, 0.004, 0.024], [0, 0.0102, 0], [0, 0, 0], 'white'],
    ...Array.from({ length: 12 }, (_, i) => ['turret', 'b', [0.002, 0.016, 0.0016], [Math.cos(i * 0.5236) * 0.0127, 0, Math.sin(i * 0.5236) * 0.0127], [0, -i * 0.5236, 0], 'steel']), // ribbels
    ['root', 'cy', [0.016, 0.006], [0, 0.123, -0.11], [0, 0, 0], 'dark'],
    // grendel
    ['bolt', 'cz', [0.0095, 0.13], [0, 0, 0.005], [0, 0, 0], 'steel'],
    ...[0, 1, 2].map((i) => ['bolt', 'cz', [0.0098, 0.006], [0, 0, -0.03 + i * 0.012], [0, 0, 0], 'blued']), // groeven
    ['bolt', 'ex', { w: 0.009, bev: 0.0015, pts: [[0.052, 0.003], [0.068, 0.003], ['q', 0.064, -0.01, 0.06, -0.004], ['q', 0.058, -0.004, 0.052, -0.003]] }, [0, 0, 0], [0, 0.0, 1.45], 'steel'], // handgreep-arm
    ['bolt', 's', [0.0125], [0.053, -0.002, 0.062], [0, 0, 0], 'polyGrip'], // tactische knop
    ['bolt', 'la', [[0.0001, 0.065], [0.0125, 0.065], [0.0125, 0.09], [0.009, 0.1], [0.0001, 0.1]], [0, 0, 0], [0, 0, 0], 'blued'], // grendelhuls achter
    ['bolt', 'cz', [0.0025, 0.008], [0, 0.006, 0.102], [0, 0, 0], 'red'], // spanindicator
    ['trigger', 'ex', { w: 0.006, bev: 0.0008, pts: [[0.003, 0.0], [-0.003, 0.0], ['q', -0.008, -0.011, -0.003, -0.022], [0.001, -0.022], ['q', -0.003, -0.011, 0.003, 0.0]] }, [0, 0, 0], [0, 0, 0], 'steel'],
    // magazijn
    ['mag', 'rb', [0.034, 0.072, 0.082, 0.003], [0, -0.008, 0], [0, 0, 0], 'dark'], ['mag', 'rb', [0.038, 0.012, 0.088, 0.004], [0, -0.046, 0], [0, 0, 0], 'poly'],
    ['mag', 'cz', [0.0058, 0.07], [0.003, 0.03, -0.004], [0, 0, 0], 'brass'], ['mag', 'cz', [0.0058, 0.07], [-0.004, 0.024, -0.004], [0, 0, 0], 'brass'],
    ['mag', 'cz', [0.0035, 0.012, 0.001], [0.003, 0.03, -0.045], [0, 0, 0], 'copper'],
    // bipod (ingeklapt)
    ['bipod', 'rb', [0.03, 0.016, 0.03, 0.004], [0, -0.008, 0], [0, 0, 0], 'dark'],
    ['bipod', 'rb', [0.008, 0.008, 0.18, 0.003], [0.014, -0.014, 0.09], [0, 0, 0], 'dark'], ['bipod', 'rb', [0.008, 0.008, 0.18, 0.003], [-0.014, -0.014, 0.09], [0, 0, 0], 'dark'],
    ['bipod', 'rb', [0.012, 0.01, 0.016, 0.004], [0.014, -0.016, 0.18], [0, 0, 0], 'rubber'], ['bipod', 'rb', [0.012, 0.01, 0.016, 0.004], [-0.014, -0.016, 0.18], [0, 0, 0], 'rubber'],
  ],
  sockets: {
    grip: { g: 'root', p: [0, -0.034, 0.012], r: [-0.35, 0, 0] },
    support: { g: 'root', p: [0, -0.034, -0.38], ...SUPPORT_B, curl: 0.9 },
    magBase: { g: 'mag', p: [0, -0.04, 0], r: [0, 0, 0], curl: 0.8 },
    boltHandle: { g: 'bolt', p: [0.053, 0.012, 0.064], r: [-0.25, 0, 0.3], curl: 0.7 },
    turret: { g: 'root', p: [0.0, 0.16, -0.115], r: [0, 0, PI / 2], curl: 0.4 },
    muzzle: { g: 'root', p: [0, 0.035, -0.79] }, eject: { g: 'root', p: [0.025, 0.04, -0.07] },
    sight: { g: 'root', p: [0, 0.105, 0.115] }, lens: { g: 'root', p: [0, 0.105, 0.1132] },
  },
  magTravel: 0.12, magDir: 'mag',
};
const sniperChannels = { boltRot: ['bolt', 'r', 'z', 1.35], boltSlide: ['bolt', 'p', 'z', 0.095], mag: ['mag', 'p', 'magdir', 0.12], trigger: ['trigger', 'r', 'x', 0.3], turret: ['turret', 'r', 'y', 3.0] };
const boltCycle = (t0, extra = {}) => ({
  boltRot: [[t0 + 0.12, 0], [t0 + 0.23, 1], [t0 + 0.6, 1], [t0 + 0.7, 0]],
  boltSlide: [[t0 + 0.23, 0], [t0 + 0.39, 1], [t0 + 0.47, 1], [t0 + 0.6, 0]], ...extra,
});
const boltEv = (t0) => [[t0 + 0.2, 'mech', 'boltUp'], [t0 + 0.36, 'mech', 'boltBack'], [t0 + 0.39, 'eject'], [t0 + 0.56, 'mech', 'boltFwd'], [t0 + 0.6, 'chamber'], [t0 + 0.69, 'mech', 'boltDown']];
const sniperClips = {
  drawFirst: {
    dur: 2.0, w: [wz(0, 0.05, -0.32, 0.15, -0.9, 0.4, 0.6), wz(0.45, 0.02, -0.02, 0.03, -0.05, 0.08, 0.15), wz(0.7, 0.01, -0.01, 0.02, 0.0, 0.06, 0.18), wz(1.45, 0.01, -0.012, 0.02, 0.0, 0.06, 0.18), wz(2.0, 0, 0, 0, 0, 0, 0)],
    lh: [[0, POUCH_LOW], [0.4, 'support'], [2.0, 'support']],
    rh: [[0, 'grip'], [0.6, 'grip'], [0.72, 'boltHandle'], [1.42, 'boltHandle'], [1.58, 'grip'], [2.0, 'grip']],
    ch: { boltRot: [[0.72, 0], [0.82, 1], [1.28, 1], [1.38, 0]], boltSlide: [[0.82, 0], [0.95, 0.3], [1.15, 0.3], [1.27, 0]] },
    ev: [[0, 'mech', 'cloth'], [0.8, 'mech', 'boltUp'], [0.95, 'mech', 'magTap'], [1.27, 'mech', 'boltFwd'], [1.37, 'mech', 'boltDown']],
  },
  draw: { dur: 0.7, w: [wz(0, 0.05, -0.3, 0.12, -0.8, 0.35, 0.5), wz(0.5, 0, 0.01, 0, 0.03, 0, 0), wz(0.7, 0, 0, 0, 0, 0, 0)], lh: [[0, POUCH_LOW], [0.35, 'support'], [0.7, 'support']], ev: [[0, 'mech', 'cloth']] },
  holster: { dur: 0.5, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.5, 0.05, -0.32, 0.12, -0.8, 0.35, 0.5)], lh: [[0, 'support'], [0.25, POUCH_LOW], [0.5, POUCH_LOW]], ev: [[0, 'mech', 'cloth']] },
  cycle: {
    dur: 0.95, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.25, 0.004, -0.008, 0.01, -0.015, 0.015, 0.05), wz(0.45, 0.0, -0.012, 0.022, -0.02, 0.02, 0.065), wz(0.72, 0, -0.004, 0.004, 0, 0, 0.015), wz(0.95, 0, 0, 0, 0, 0, 0)],
    rh: [[0, 'grip'], [0.11, 'boltHandle'], [0.74, 'boltHandle'], [0.9, 'grip']],
    ch: boltCycle(0), ev: boltEv(0),
  },
  reloadTac: {
    dur: 2.5, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.3, -0.02, 0.06, 0.06, 0.25, 0.15, -0.35), wz(1.5, -0.02, 0.065, 0.06, 0.28, 0.15, -0.38), wz(1.62, 0, 0.04, 0.03, 0.1, 0.15, -0.36), wz(1.75, 0, 0.026, 0.03, 0.13, 0.15, -0.36), wz(2.2, 0, 0.004, 0, 0.01, 0.01, -0.03), wz(2.5, 0, 0, 0, 0, 0, 0)],
    lh: [[0, 'support'], [0.3, 'support'], [0.52, 'magBase'], [0.82, POUCH], [1.05, POUCH], [1.35, 'magwellBelow'], [1.55, 'magBase'], [1.68, 'magBase'], [2.0, 'support'], [2.5, 'support']],
    ch: { mag: [[0, 0], [0.48, 0], [0.56, 0.3], [1.35, 0.6], [1.53, 0]] },
    ev: [[0.5, 'mech', 'magOut'], [0.54, 'magHand'], [0.86, 'magStow'], [0.86, 'mech', 'cloth'], [1.0, 'magNew'], [1.35, 'magGun'], [1.52, 'mech', 'magIn'], [1.52, 'ammoIn']],
  },
  reloadEmpty: {
    dur: 3.35, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.3, -0.02, 0.06, 0.06, 0.25, 0.15, -0.35), wz(1.4, -0.02, 0.065, 0.06, 0.28, 0.15, -0.38), wz(1.55, 0, 0.04, 0.03, 0.1, 0.15, -0.36), wz(1.7, 0, 0.026, 0.03, 0.12, 0.12, -0.2),
      wz(2.1, 0.004, -0.008, 0.015, -0.015, 0.015, 0.05), wz(2.4, 0, -0.012, 0.022, -0.02, 0.02, 0.065), wz(2.8, 0, -0.004, 0.004, 0, 0, 0.015), wz(3.35, 0, 0, 0, 0, 0, 0)],
    lh: [[0, 'support'], [0.3, 'support'], [0.6, POUCH], [0.95, POUCH], [1.25, 'magwellBelow'], [1.45, 'magBase'], [1.58, 'magBase'], [1.9, 'support'], [3.35, 'support']],
    rh: [[0, 'grip'], [1.85, 'grip'], [1.98, 'boltHandle'], [2.62, 'boltHandle'], [2.78, 'grip'], [3.35, 'grip']],
    ch: { mag: [[0, 0], [0.42, 0], [0.5, 0.5], [1.25, 0.6], [1.43, 0]], ...boltCycle(1.87) },
    ev: [[0.42, 'mech', 'magOut'], [0.5, 'magDrop'], [0.7, 'mech', 'cloth'], [0.88, 'magNew'], [1.25, 'magGun'], [1.42, 'mech', 'magIn'], [1.42, 'ammoIn'], [2.07, 'mech', 'boltUp'], [2.23, 'mech', 'boltBack'], [2.43, 'mech', 'boltFwd'], [2.47, 'chamber'], [2.56, 'mech', 'boltDown']],
  },
  inspect: {
    dur: 3.4, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.5, -0.03, 0.03, 0.04, 0.1, 0.55, 0.2), wz(1.3, -0.035, 0.035, 0.04, 0.12, 0.6, 0.22), wz(1.7, -0.02, 0.02, 0.03, 0.15, 0.05, -0.1), wz(2.8, -0.02, 0.02, 0.03, 0.16, 0.05, -0.1), wz(3.4, 0, 0, 0, 0, 0, 0)],
    lh: [[0, 'support'], [1.6, 'support'], [1.85, 'turret'], [2.7, 'turret'], [3.0, 'support'], [3.4, 'support']],
    ch: { turret: [[1.9, 0], [2.2, 0.25], [2.45, 0.25], [2.65, 0]] },
    ev: [[0.1, 'mech', 'cloth'], [2.0, 'mech', 'turret'], [2.25, 'mech', 'turret'], [2.55, 'mech', 'turret']],
  },
  melee: { dur: 0.65, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.12, 0.03, 0.02, 0.05, 0.2, 0.3, 0.4), wz(0.24, -0.03, -0.01, -0.16, -0.15, -0.15, -0.2), wz(0.65, 0, 0, 0, 0, 0, 0)], ev: [[0.22, 'meleeHit', 45]] },
};

// ======================================================================== GENERIEK GEWEER (AR / BR / SMG / DMR / LMG)
/** Parametrisch blockout-geweer. o: {len, barrel, stock, mag:'curved'|'straight'|'box'|'stick', sight:'dot'|'irons'|'scope', color, chSide, lmg} */
function rifleModel(o) {
  const c = o.color || 'poly', recvL = o.recv || 0.26, bl = o.barrel, hg = o.hg || 0.28;
  const front = -recvL + 0.07, hgEnd = front - hg, muz = front - bl;
  const parts = [
    // pistoolgreep: profiel met vingersteun + stippling
    ['root', 'ex', { w: 0.031, bev: 0.004, pts: [[-0.012, 0.004], [0.036, 0.006], ['q', 0.042, -0.04, 0.054, -0.082], [0.016, -0.09], ['q', 0.012, -0.06, -0.002, -0.05], ['q', 0.004, -0.03, -0.012, 0.004]] }, [0, 0, 0], [0, 0, 0], c === 'wood' ? 'wood' : c === 'poly' ? 'polyGrip' : c],
    // receiver: upper + lower met magazijnschacht in één profiel
    ['root', 'ex', { w: 0.042, bev: 0.003, pts: [[0.07, 0.06], [front, 0.06], [front, 0.014], [-0.1, 0.014], [-0.098, -0.016], [-0.026, -0.016], [-0.02, 0.0], [0.03, 0.0], [0.058, 0.006], [0.075, 0.02], [0.075, 0.056]] }, [0, 0, 0], [0, 0, 0], 'blued'],
    ['root', 'b', [0.0435, 0.004, recvL - 0.01], [0, 0.034, -recvL / 2 + 0.07], [0, 0, 0], 'dark'], // naad upper/lower
    ['root', 'cx', [0.0025, 0.044], [0, 0.026, 0.05], [0, 0, 0], 'steel'], ['root', 'cx', [0.0025, 0.044], [0, 0.008, -0.105], [0, 0, 0], 'steel'], // pennen
    ['root', 'rb', [0.006, 0.016, 0.02, 0.002], [-0.022, 0.006, -0.06], [0, 0, 0], 'dark'], // magazijnknop
    ['root', 'rb', [0.004, 0.024, 0.012, 0.0015], [-0.022, 0.03, -0.075], [0, 0, 0], 'dark'], // boutvanger
    ['root', 'rail', [recvL + hg - 0.01, 0.022], [0, 0.064, -(recvL + hg) / 2 + 0.07], [0, 0, 0], 'dark'],
    // handguard: afgerond met M-LOK-sleuven aan beide kanten en onder
    ['root', 'rb', [0.05, 0.05, hg, 0.012], [0, 0.034, front - hg / 2], [0, 0, 0], c],
    ...Array.from({ length: Math.floor(hg / 0.05) }, (_, i) => [[0.0252, 'r'], [-0.0252, 'l']].map(([x]) => ['root', 'rb', [0.002, 0.008, 0.032, 0.001], [x, 0.034, front - 0.03 - i * 0.05], [0, 0, 0], 'dark'])).flat(),
    ...Array.from({ length: Math.floor(hg / 0.05) }, (_, i) => ['root', 'rb', [0.008, 0.002, 0.032, 0.001], [0, 0.0088, front - 0.03 - i * 0.05], [0, 0, 0], 'dark']),
    // loop, gasblok, flash hider (birdcage met sleuven)
    ['root', 'la', [[0.0001, front], [0.0095, front], [0.0088, front - 0.05], [0.0082, muz + 0.06], [0.0078, muz], [0.0001, muz]], [0, 0.035, 0], [0, 0, 0], 'blued'],
    ['root', 'rb', [0.024, 0.026, 0.026, 0.003], [0, 0.04, Math.max(hgEnd - 0.03, muz + 0.07)], [0, 0, 0], 'parkerized'],
    ['root', 'la', [[0.0001, muz + 0.01], [0.0112, muz + 0.01], [0.0118, muz], [0.0118, muz - 0.045], [0.0108, muz - 0.05], [0.0001, muz - 0.05]], [0, 0.035, 0], [0, 0, 0], 'parkerized'],
    ...[0, 1, 2].map((i) => ['root', 'b', [0.024, 0.004, 0.026], [0, 0.035 + (i - 1) * 0.0075, muz - 0.025], [0, 0, 0], 'dark']),
    ['root', 'cz', [0.0042, 0.004], [0, 0.035, muz - 0.051], [0, 0, 0], 'dark'],
    ['root', 'b', [0.0018, 0.016, 0.05], [0.0212, 0.04, -0.03], [0, 0, 0], 'dark'], // ejection port
    ['root', 'rb', [0.004, 0.01, 0.012, 0.0015], [0.0225, 0.04, 0.004], [0, 0, 0], 'dark'], // forward assist
    ['root', 'ex', { w: 0.012, bev: 0.0012, pts: [[-0.09, -0.012], ['q', -0.09, -0.026, -0.075, -0.026], [-0.012, -0.024], [-0.004, -0.004], [-0.012, -0.004], [-0.018, -0.016], [-0.07, -0.018], ['q', -0.082, -0.018, -0.082, -0.01]] }, [0, 0, 0], [0, 0, 0], 'dark'], // trekkerbeugel
    ['carrier', 'rb', [0.004, 0.012, 0.03, 0.0015], [0.02, 0, 0], [0, 0, 0], 'steel'],
    ['trigger', 'ex', { w: 0.006, bev: 0.0008, pts: [[0.003, 0.0], [-0.003, 0.0], ['q', -0.008, -0.011, -0.003, -0.022], [0.001, -0.022], ['q', -0.003, -0.011, 0.003, 0.0]] }, [0, 0, 0], [0, 0, 0], 'dark'],
    ['selector', 'rb', [0.004, 0.006, 0.018, 0.0015], [-0.001, 0, 0.006], [0, 0, 0], 'dark'],
    ['charge', 'rb', o.chSide ? [0.012, 0.01, 0.02, 0.003] : [0.042, 0.009, 0.012, 0.003], [0, 0, 0], [0, 0, 0], 'dark'],
  ];
  // kolf: buffer tube + skeletkolf met uitsparing en kolfplaat
  if (o.stock !== false) parts.push(
    ['root', 'la', [[0.0001, 0.075], [0.0145, 0.075], [0.0145, 0.29], [0.0001, 0.29]], [0, 0.04, 0], [0, 0, 0], 'dark'],
    ['root', 'ex', { w: 0.04, bev: 0.004, pts: [[0.11, 0.058], [0.318, 0.056], [0.318, -0.06], [0.25, -0.042], ['q', 0.17, -0.012, 0.13, 0.02], [0.11, 0.022]], holes: [[[0.2, 0.03], [0.29, 0.032], [0.29, -0.03], [0.24, -0.018], ['q', 0.21, -0.002, 0.2, 0.03]]] }, [0, 0, 0], [0, 0, 0], c === 'wood' ? 'wood' : c],
    ['root', 'rb', [0.043, 0.12, 0.022, 0.008], [0, -0.004, 0.328], [0, 0, 0], 'rubber'],
    ['root', 'rb', [0.012, 0.016, 0.04, 0.004], [0, 0.022, 0.13], [0, 0, 0], 'dark']); // verstel-hendel
  // magazijn
  const CURVED = [[-0.004, 0.012], [0.052, 0.004], ['q', 0.047, -0.08, 0.018, -0.154], [-0.038, -0.142], ['q', -0.01, -0.06, -0.004, 0.012]];
  const magParts = {
    curved: [['mag', 'ex', { w: 0.026, bev: 0.003, pts: CURVED }, [0, 0, 0], [0, 0, 0], o.magColor || 'dark'], ['mag', 'rb', [0.03, 0.012, 0.062, 0.004], [0, -0.148, -0.01], [0.2, 0, 0], 'poly'],
      ...[0, 1, 2].map((i) => ['mag', 'b', [0.0275, 0.004, 0.044], [0, -0.03 - i * 0.035, 0.024 - i * 0.012], [0.12 + i * 0.08, 0, 0], 'dark'])],
    straight: [['mag', 'rb', [0.026, 0.13, 0.05, 0.003], [0, -0.06, 0], [0.05, 0, 0], 'dark'], ['mag', 'rb', [0.03, 0.012, 0.054, 0.004], [0, -0.125, 0.003], [0.05, 0, 0], 'poly']],
    stick: [['mag', 'rb', [0.024, 0.2, 0.03, 0.003], [0, -0.095, 0.01], [0.08, 0, 0], 'dark'], ['mag', 'rb', [0.028, 0.012, 0.034, 0.004], [0, -0.195, 0.018], [0.08, 0, 0], 'poly']],
    box: [['mag', 'rb', [0.07, 0.11, 0.1, 0.008], [0.012, -0.05, 0], [0, 0, 0], 'olive'], ['mag', 'rb', [0.074, 0.01, 0.104, 0.003], [0.012, -0.105, 0], [0, 0, 0], 'dark'], ['mag', 'rb', [0.03, 0.02, 0.006, 0.002], [0.05, -0.04, 0], [0, 0, 0], 'dark']],
  }[o.mag];
  parts.push(...magParts, ['mag', 'cz', [0.0045, 0.03], [0, 0.005, -0.005], [0, 0, 0], 'brass'], ['mag', 'cz', [0.003, 0.008, 0.001], [0, 0.005, -0.024], [0, 0, 0], 'copper']);
  // vizier
  if (o.sight === 'dot') parts.push(['optic', 'b', [0.034, 0.008, 0.06], [0, 0.076, -0.02], [0, 0, 0], 'dark'], ['optic', 'b', [0.036, 0.042, 0.008], [0, 0.1, -0.045], [0, 0, 0], 'dark'], ['optic', 'b', [0.036, 0.042, 0.008], [0, 0.1, 0.005], [0, 0, 0], 'dark'], ['optic', 'b', [0.004, 0.042, 0.05], [0.016, 0.1, -0.02], [0, 0, 0], 'dark'], ['optic', 'b', [0.004, 0.042, 0.05], [-0.016, 0.1, -0.02], [0, 0, 0], 'dark'], ['optic', 'b', [0.036, 0.004, 0.05], [0, 0.12, -0.02], [0, 0, 0], 'dark'], ['optic', 'b', [0.0016, 0.0016, 0.001], [0, 0.098, -0.045], [0, 0, 0], 'reddot']);
  if (o.sight === 'irons') parts.push(['optic', 'b', [0.012, 0.03, 0.012], [0, 0.085, 0.05], [0, 0, 0], 'dark'], ['optic', 'b', [0.004, 0.028, 0.004], [0, 0.084, -recvL - hg + 0.1], [0, 0, 0], 'dark']);
  if (o.sight === 'scope') parts.push(['optic', 'cz', [0.015, 0.22], [0, 0.103, -0.03], [0, 0, 0], 'dark'], ['optic', 'cz', [0.021, 0.06, 0.015], [0, 0.103, -0.16], [0, 0, 0], 'dark'], ['optic', 'cz', [0.019, 0.05, 0.015], [0, 0.103, 0.1], [0, 0, 0], 'dark'], ['optic', 'cy', [0.011, 0.016], [0, 0.123, -0.03], [0, 0, 0], 'dark'], ['optic', 'b', [0.01, 0.026, 0.016], [0, 0.08, -0.09], [0, 0, 0], 'dark'], ['optic', 'b', [0.01, 0.026, 0.016], [0, 0.08, 0.03], [0, 0, 0], 'dark']);
  if (o.lmg) parts.push(['cover', 'b', [0.05, 0.016, 0.18], [0, 0.008, -0.09], [0, 0, 0], 'blued'], ['root', 'b', [0.008, 0.06, 0.008], [0, 0.0, -recvL - hg + 0.13], [0.3, 0, 0], 'dark'], ['root', 'b', [0.008, 0.06, 0.008], [0.02, 0.0, -recvL - hg + 0.13], [0.3, 0, 0.3], 'dark']);
  if (o.vertGrip) parts.push(['root', 'b', [0.026, 0.06, 0.03], [0, -0.02, -recvL + 0.07 - hg * 0.55], [0, 0, 0], 'dark']);
  const sightY = o.sight === 'dot' ? 0.098 : o.sight === 'scope' ? 0.103 : 0.099;
  const sightZ = o.sight === 'dot' ? 0.06 : o.sight === 'scope' ? 0.128 : 0.058;
  const hgMid = -recvL + 0.07 - hg * (o.vertGrip ? 0.55 : 0.6);
  return {
    groups: {
      mag: { pivot: [0, -0.002, -0.06] }, carrier: { pivot: [0, 0.04, -0.03] }, trigger: { pivot: [0, -0.005, -0.012] },
      selector: { pivot: [-0.022, 0.012, 0.0] }, charge: { pivot: o.chSide ? [-0.03, 0.045, -0.12] : [0, 0.066, 0.062] },
      ...(o.lmg ? { cover: { pivot: [0, 0.07, 0.05] } } : {}), optic: { pivot: [0, 0, 0] },
    },
    info: { recvL, hg, bl, front, muz, sight: o.sight, lmg: !!o.lmg },
    parts, magTravel: o.mag === 'box' ? 0.12 : 0.17, magDir: 'mag',
    sockets: {
      grip: { g: 'root', p: [0, -0.036, 0.014], r: [-0.35, 0, 0] },
      support: o.vertGrip ? { g: 'root', p: [0, -0.03, hgMid], r: [-0.1, 0, 0], curl: 1 } : { g: 'root', p: [0, 0.0, hgMid], ...SUPPORT_B, curl: 0.9 },
      magBase: { g: 'mag', p: o.mag === 'box' ? [0.012, -0.1, 0] : [0, o.mag === 'stick' ? -0.17 : -0.12, o.mag === 'curved' ? 0.035 : 0.012], r: [o.mag === 'curved' ? 0.25 : 0, 0, 0], curl: 0.85 },
      chargingHandle: { g: 'charge', p: o.chSide ? [-0.01, 0, 0] : [0, 0.016, 0.004], ...(o.chSide ? { r: [0, 0, 0] } : OVER_B), curl: 0.7 },
      // boutvanger links op het receiver (boven de magazijnschacht): duim drukt hem in na een lege reload
      boltCatch: { g: 'root', p: [-0.034, 0.012, -0.045], r: [0, 0, -1.4], curl: 0.55 },
      cover: o.lmg ? { g: 'cover', p: [0, 0.03, -0.1], ...OVER_B, curl: 0.4 } : { g: 'root', p: [0, 0.1, 0] },
      muzzle: { g: 'root', p: [0, 0.035, -recvL + 0.07 - bl - 0.045] }, eject: { g: 'root', p: [0.026, 0.04, -0.03] },
      sight: { g: 'root', p: [0, sightY, sightZ] }, lens: { g: 'root', p: [0, sightY, sightZ - 0.002] },
    },
  };
}
const rifleChannels = (o) => ({ charge: ['charge', 'p', 'z', o.chSide ? 0.08 : 0.07], carrier: ['carrier', 'p', 'z', 0.06], mag: ['mag', 'p', 'magdir', o.mag === 'box' ? 0.12 : 0.17], trigger: ['trigger', 'r', 'x', 0.3], selector: ['selector', 'r', 'x', 1.4], cover: ['cover', 'r', 'x', -1.3] });
/** Generieke clips voor magazijngevoede geweren; s schaalt de timing (zwaarder = trager). */
function rifleClips(s = 1, o = {}) {
  const T = (x) => x * s;
  const tilt = [-0.03, 0.065, 0.06, 0.24, 0.16, o.lmg ? -0.25 : 0.48];
  const tiltK = (t, extra = [0, 0, 0, 0, 0, 0]) => wz(T(t), ...tilt.map((v, i) => v + extra[i]));
  const chargeLH = o.chSide;
  const reloadW = (end) => [wz(0, 0, 0, 0, 0, 0, 0), tiltK(0.28), tiltK(0.9), tiltK(1.12, [0, 0.016, 0, -0.04, 0, 0]), tiltK(1.24, [0, 0.004, 0, -0.01, 0, 0]), wz(T(end - 0.35), 0, 0.004, 0, 0.01, 0.01, 0.02), wz(T(end), 0, 0, 0, 0, 0, 0)];
  const lmgExtra = o.lmg ? 0.8 : 0;
  const clips = {
    draw: { dur: T(0.62), w: [wz(0, 0.05, -0.3, 0.12, -0.9, 0.35, 0.5), wz(T(0.45), 0, 0.01, 0, 0.03, 0, 0), wz(T(0.62), 0, 0, 0, 0, 0, 0)], lh: [[0, POUCH_LOW], [T(0.32), 'support'], [T(0.62), 'support']], ev: [[0, 'mech', 'cloth']] },
    drawFirst: {
      dur: T(1.5), w: [wz(0, 0.05, -0.3, 0.12, -0.9, 0.35, 0.5), wz(T(0.45), 0, 0.01, 0, 0.03, 0.1, 0.25), wz(T(1.05), 0, 0.01, 0, 0.03, 0.1, 0.28), wz(T(1.5), 0, 0, 0, 0, 0, 0)],
      lh: [[0, POUCH_LOW], [T(0.35), 'support'], [T(0.55), 'chargingHandle'], [T(1.0), 'chargingHandle'], [T(1.2), 'support'], [T(1.5), 'support']],
      ch: { charge: [[T(0.6), 0], [T(0.72), 0.35], [T(0.9), 0.35], [T(0.98), 0]] }, ev: [[0, 'mech', 'cloth'], [T(0.7), 'mech', 'magTap'], [T(0.97), 'mech', 'slideFwd']],
    },
    holster: { dur: T(0.45), w: [wz(0, 0, 0, 0, 0, 0, 0), wz(T(0.45), 0.05, -0.32, 0.12, -0.9, 0.35, 0.5)], lh: [[0, 'support'], [T(0.25), POUCH_LOW], [T(0.45), POUCH_LOW]], ev: [[0, 'mech', 'cloth']] },
    reloadTac: {
      dur: T(2.1 + lmgExtra * 1.6), w: reloadW(2.1 + lmgExtra * 1.6),
      lh: o.lmg
        ? [[0, 'support'], [T(0.3), 'cover'], [T(0.55), 'cover'], [T(0.75), 'magBase'], [T(1.0), POUCH], [T(1.3), POUCH], [T(1.6), 'magwellBelow'], [T(1.8), 'magBase'], [T(2.1), 'cover'], [T(2.45), 'cover'], [T(2.75), 'support'], [T(3.38), 'support']]
        : [[0, 'support'], [T(0.3), 'support'], [T(0.48), 'magBase'], [T(0.75), POUCH], [T(0.95), POUCH], [T(1.1), 'magwellBelow'], [T(1.22), 'magBase'], [T(1.32), 'magBase'], [T(1.6), 'support'], [T(2.1), 'support']],
      ch: o.lmg ? { cover: [[T(0.35), 0], [T(0.55), 1], [T(2.15), 1], [T(2.4), 0]], mag: [[0, 0], [T(0.72), 0], [T(0.8), 0.3], [T(1.6), 0.6], [T(1.78), 0]] }
        : { mag: [[0, 0], [T(0.42), 0], [T(0.5), 0.35], [T(1.1), 0.6], [T(1.2), 0]] },
      ev: o.lmg
        ? [[T(0.4), 'mech', 'coverOpen'], [T(0.74), 'mech', 'magOut'], [T(0.78), 'magHand'], [T(1.02), 'magStow'], [T(1.15), 'magNew'], [T(1.6), 'magGun'], [T(1.76), 'mech', 'magIn'], [T(1.76), 'ammoIn'], [T(2.35), 'mech', 'coverClose']]
        : [[T(0.42), 'mech', 'magOut'], [T(0.48), 'magHand'], [T(0.78), 'magStow'], [T(0.78), 'mech', 'cloth'], [T(0.9), 'magNew'], [T(1.1), 'magGun'], [T(1.19), 'mech', 'magIn'], [T(1.19), 'ammoIn']],
    },
    reloadEmpty: {
      dur: T(2.75 + lmgExtra * 1.4), w: [...reloadW(2.75 + lmgExtra * 1.4).slice(0, 5), tiltK(1.55, [0, 0, 0, 0, -0.05, -0.25]), wz(T(1.95 + lmgExtra * 1.4), 0, -0.008, 0.01, 0, 0, 0.08), wz(T(2.75 + lmgExtra * 1.4), 0, 0, 0, 0, 0, 0)],
      lh: o.lmg
        ? [[0, 'support'], [T(0.3), 'cover'], [T(0.55), 'cover'], [T(0.95), POUCH], [T(1.3), POUCH], [T(1.6), 'magwellBelow'], [T(1.8), 'magBase'], [T(2.1), 'cover'], [T(2.45), 'cover'], [T(2.7), 'chargingHandle'], [T(3.25), 'chargingHandle'], [T(3.5), 'support'], [T(3.87), 'support']]
        : [[0, 'support'], [T(0.25), 'support'], [T(0.6), POUCH], [T(0.82), POUCH], [T(1.05), 'magwellBelow'], [T(1.17), 'magBase'], [T(1.28), 'magBase'], [T(1.5), chargeLH ? 'chargingHandle' : 'boltCatch'], [T(1.95), chargeLH ? 'chargingHandle' : 'boltCatch'], [T(2.2), 'support'], [T(2.75), 'support']],
      ch: o.lmg ? { cover: [[T(0.35), 0], [T(0.55), 1], [T(2.15), 1], [T(2.4), 0]], mag: [[0, 0], [T(0.6), 0], [T(0.7), 0.5], [T(1.6), 0.6], [T(1.78), 0]], charge: [[T(2.75), 0], [T(2.95), 1], [T(3.05), 1], [T(3.12), 0, 'lin']] }
        : { mag: [[0, 0], [T(0.3), 0], [T(0.4), 0.55], [T(1.05), 0.6], [T(1.15), 0]], ...(chargeLH ? { charge: [[T(1.55), 0], [T(1.72), 1], [T(1.8), 1], [T(1.86), 0, 'lin']] } : {}), carrier: [[T(1.55), 1], [T(1.72), 1], [T(1.8), 1], [T(1.86), 0, 'lin']] },
      ev: o.lmg
        ? [[T(0.4), 'mech', 'coverOpen'], [T(0.68), 'mech', 'magOut'], [T(0.72), 'magDrop'], [T(1.15), 'magNew'], [T(1.6), 'magGun'], [T(1.76), 'mech', 'magIn'], [T(1.76), 'ammoIn'], [T(2.35), 'mech', 'coverClose'], [T(2.9), 'mech', 'charge'], [T(3.1), 'chamber']]
        : [[T(0.3), 'mech', 'magOut'], [T(0.4), 'magDrop'], [T(0.62), 'mech', 'cloth'], [T(0.7), 'magNew'], [T(1.05), 'magGun'], [T(1.14), 'mech', 'magIn'], [T(1.14), 'ammoIn'], [T(1.58), 'mech', chargeLH ? 'charge' : 'magTap'], [T(1.86), 'mech', 'slideFwd'], [T(1.86), 'chamber']],
    },
    inspect: {
      dur: T(3.0), w: [wz(0, 0, 0, 0, 0, 0, 0), wz(T(0.5), -0.03, 0.03, 0.04, 0.12, 0.6, 0.35), wz(T(1.3), -0.035, 0.035, 0.04, 0.14, 0.65, 0.38), wz(T(1.8), -0.02, 0.0, 0.03, -0.1, -0.35, -0.5), wz(T(2.5), -0.02, 0.005, 0.03, -0.12, -0.38, -0.52), wz(T(3.0), 0, 0, 0, 0, 0, 0)],
      lh: [[0, 'support'], [T(3.0), 'support']], ev: [[T(0.1), 'mech', 'cloth'], [T(1.5), 'mech', 'cloth']],
    },
    selector: { dur: 0.42, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.15, 0.004, 0.006, 0.01, 0.02, 0.05, 0.12), wz(0.42, 0, 0, 0, 0, 0, 0)], ev: [[0.16, 'mech', 'selector'], [0.16, 'toggleMode']] },
    melee: { dur: 0.7, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.12, 0.03, 0.02, 0.05, 0.2, 0.3, 0.4), wz(0.25, -0.03, -0.01, -0.18, -0.15, -0.15, -0.2), wz(0.7, 0, 0, 0, 0, 0, 0)], ev: [[0.23, 'meleeHit', 45]] },
  };
  return clips;
}
function rifleDef(id, o) {
  return {
    id, kind: 'gun', ...o.stats, model: rifleModel(o), channels: rifleChannels(o), clips: rifleClips(o.animScale || 1, o),
    fireCarrier: true, casing: o.casing || 'small', lhDefault: 'support',
  };
}

// ======================================================================== SHOTGUN (pump)
const shotgunModel = {
  groups: { pump: { pivot: [0, 0.008, -0.36] }, trigger: { pivot: [0, -0.005, -0.012] }, bolt: { pivot: [0.021, 0.04, -0.04] }, shellHand: { pivot: [0, 0, 0] } },
  parts: [
    // kolf met geïntegreerde pistoolgreep
    ['root', 'ex', { w: 0.04, bev: 0.006, pts: [[0.068, 0.058], [0.2, 0.05], [0.34, 0.048], [0.345, -0.075], [0.25, -0.05], ['q', 0.1, -0.02, 0.065, -0.045], [0.05, -0.09], [0.012, -0.088], ['q', 0.006, -0.04, -0.004, 0.0], [0.068, 0.0]] }, [0, 0, 0], [0, 0, 0], 'poly'],
    ['root', 'rb', [0.0415, 0.06, 0.045, 0.01], [0, -0.045, 0.03], [-0.25, 0, 0], 'polyGrip'],
    ['root', 'rb', [0.044, 0.13, 0.026, 0.01], [0, -0.012, 0.352], [0, 0, 0], 'rubber'],
    // receiver (afgerond profiel) met poorten
    ['root', 'ex', { w: 0.042, bev: 0.005, pts: [[0.07, 0.063], [-0.17, 0.063], [-0.17, -0.002], [-0.02, -0.004], [0.07, 0.002]] }, [0, 0, 0], [0, 0, 0], 'blued'],
    ['root', 'b', [0.0018, 0.026, 0.06], [0.0212, 0.04, -0.04], [0, 0, 0], 'dark'], // ejection port
    ['root', 'rb', [0.018, 0.004, 0.07, 0.0015], [0, -0.004, -0.1], [0, 0, 0], 'dark'], // laadopening
    ['root', 'cx', [0.004, 0.046], [0, 0.0, 0.03], [0, 0, 0], 'steel'], // veiligheidspal
    ['root', 'ex', { w: 0.012, bev: 0.0012, pts: [[-0.06, -0.002], ['q', -0.062, -0.03, -0.045, -0.03], [-0.01, -0.028], [0.0, -0.002], [-0.008, -0.002], [-0.014, -0.02], [-0.044, -0.022], ['q', -0.054, -0.022, -0.052, -0.002]] }, [0, 0, 0], [0, 0, 0], 'dark'], // trekkerbeugel
    // loop met ventilatierib en korrel, buismagazijn met dop
    ['root', 'la', [[0.0001, -0.17], [0.0125, -0.17], [0.0118, -0.22], [0.0112, -0.67], [0.0001, -0.67]], [0, 0.048, 0], [0, 0, 0], 'blued'],
    ['root', 'rb', [0.008, 0.003, 0.49, 0.001], [0, 0.0635, -0.42], [0, 0, 0], 'dark'],
    ...Array.from({ length: 10 }, (_, i) => ['root', 'b', [0.004, 0.004, 0.006], [0, 0.0605, -0.2 - i * 0.05], [0, 0, 0], 'dark']),
    ['root', 's', [0.0028], [0, 0.067, -0.665], [0, 0, 0], 'dot'],
    ['root', 'la', [[0.0001, -0.17], [0.0112, -0.17], [0.0112, -0.585], [0.0125, -0.59], [0.0125, -0.61], [0.008, -0.615], [0.0001, -0.615]], [0, 0.012, 0], [0, 0, 0], 'blued'],
    ['root', 'rb', [0.026, 0.05, 0.018, 0.004], [0, 0.03, -0.62], [0, 0, 0], 'blued'], // loopband
    // pomp: gegroefde voorgreep
    ['pump', 'cz', [0.0215, 0.2], [0, 0, 0], [0, 0, 0], 'poly'], ['pump', 'rb', [0.05, 0.034, 0.2, 0.013], [0, -0.008, 0], [0, 0, 0], 'poly'],
    ...Array.from({ length: 9 }, (_, i) => ['pump', 'rb', [0.0515, 0.026, 0.006, 0.002], [0, -0.01, -0.08 + i * 0.02], [0, 0, 0], 'dark']),
    ['bolt', 'rb', [0.004, 0.022, 0.05, 0.0015], [0, 0, 0], [0, 0, 0], 'steel'],
    ['trigger', 'ex', { w: 0.006, bev: 0.0008, pts: [[0.003, 0.0], [-0.003, 0.0], ['q', -0.008, -0.011, -0.003, -0.022], [0.001, -0.022], ['q', -0.003, -0.011, 0.003, 0.0]] }, [0, 0, 0], [0, 0, 0], 'dark'],
    ['shellHand', 'cz', [0.0105, 0.05], [0, 0, -0.009], [0, 0, 0], 'shell'], ['shellHand', 'cz', [0.0108, 0.018], [0, 0, 0.026], [0, 0, 0], 'brass'],
  ],
  sockets: {
    grip: { g: 'root', p: [0, -0.036, 0.014], r: [-0.35, 0, 0] }, support: { g: 'pump', p: [0, -0.012, 0.0], ...SUPPORT_B, curl: 0.95 },
    pump: { g: 'pump', p: [0, -0.012, 0.0], ...SUPPORT_B, curl: 0.95 }, loadPort: { g: 'root', p: [-0.005, -0.03, -0.01], r: [-1.2, 0, 0], curl: 0.6 },
    muzzle: { g: 'root', p: [0, 0.048, -0.68] }, eject: { g: 'root', p: [0.026, 0.04, -0.04] }, sight: { g: 'root', p: [0, 0.068, 0.06] },
  },
  magTravel: 0, magDir: 'mag',
};
const shotgunClips = {
  draw: { dur: 0.65, w: [wz(0, 0.05, -0.3, 0.12, -0.9, 0.35, 0.5), wz(0.45, 0, 0.01, 0, 0.03, 0, 0), wz(0.65, 0, 0, 0, 0, 0, 0)], lh: [[0, POUCH_LOW], [0.35, 'pump'], [0.65, 'pump']], ev: [[0, 'mech', 'cloth']] },
  drawFirst: { dur: 1.3, w: [wz(0, 0.05, -0.3, 0.12, -0.9, 0.35, 0.5), wz(0.45, 0, 0.0, 0, 0.03, 0, 0.1), wz(1.3, 0, 0, 0, 0, 0, 0)], lh: [[0, POUCH_LOW], [0.35, 'pump'], [1.3, 'pump']], ch: { pump: [[0.6, 0], [0.75, 0.4], [0.85, 0.4], [0.95, 0]] }, ev: [[0, 'mech', 'cloth'], [0.62, 'mech', 'pumpBack'], [0.9, 'mech', 'pumpFwd']] },
  holster: { dur: 0.45, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.45, 0.05, -0.32, 0.12, -0.9, 0.35, 0.5)], lh: [[0, 'pump'], [0.25, POUCH_LOW], [0.45, POUCH_LOW]], ev: [[0, 'mech', 'cloth']] },
  pump: { dur: 0.6, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.18, 0, -0.012, 0.03, -0.02, 0, 0.04), wz(0.36, 0, -0.004, 0.0, 0.01, 0, 0.01), wz(0.6, 0, 0, 0, 0, 0, 0)], ch: { pump: [[0.05, 0], [0.2, 1], [0.27, 1], [0.4, 0]], bolt: [[0.05, 0], [0.2, 1], [0.27, 1], [0.4, 0]] }, ev: [[0.08, 'mech', 'pumpBack'], [0.2, 'eject'], [0.3, 'mech', 'pumpFwd'], [0.38, 'chamber']] },
  reloadStart: { dur: 0.4, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.4, -0.01, 0.03, 0.03, 0.25, 0.1, 0.65)], lh: [[0, 'pump'], [0.4, POUCH]], ev: [[0, 'mech', 'cloth']] },
  insert: { dur: 0.55, w: [wz(0, -0.01, 0.03, 0.03, 0.25, 0.1, 0.65), wz(0.3, -0.01, 0.034, 0.03, 0.27, 0.1, 0.66), wz(0.37, -0.01, 0.026, 0.03, 0.24, 0.1, 0.64), wz(0.55, -0.01, 0.03, 0.03, 0.25, 0.1, 0.65)], lh: [[0, POUCH], [0.08, POUCH], [0.28, 'loadPort'], [0.38, 'loadPort'], [0.55, POUCH]], ev: [[0.05, 'shellShow'], [0.34, 'mech', 'shellIn'], [0.34, 'shellIn']] },
  reloadEnd: { dur: 0.5, w: [wz(0, -0.01, 0.03, 0.03, 0.25, 0.1, 0.65), wz(0.5, 0, 0, 0, 0, 0, 0)], lh: [[0, POUCH], [0.35, 'pump'], [0.5, 'pump']] },
  reloadEndPump: { dur: 0.9, w: [wz(0, -0.01, 0.03, 0.03, 0.25, 0.1, 0.65), wz(0.4, 0, 0, 0, 0, 0, 0.05), wz(0.55, 0, -0.012, 0.03, -0.02, 0, 0.04), wz(0.9, 0, 0, 0, 0, 0, 0)], lh: [[0, POUCH], [0.35, 'pump'], [0.9, 'pump']], ch: { pump: [[0.4, 0], [0.55, 1], [0.6, 1], [0.72, 0]], bolt: [[0.4, 0], [0.55, 1], [0.6, 1], [0.72, 0]] }, ev: [[0.42, 'mech', 'pumpBack'], [0.62, 'mech', 'pumpFwd'], [0.7, 'chamber']] },
  inspect: { dur: 2.6, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.5, -0.03, 0.03, 0.04, 0.12, 0.55, 0.35), wz(1.3, -0.03, 0.03, 0.04, 0.14, 0.6, 0.38), wz(2.0, -0.02, 0.0, 0.03, -0.1, -0.3, -0.4), wz(2.6, 0, 0, 0, 0, 0, 0)], lh: [[0, 'pump'], [2.6, 'pump']], ev: [[0.1, 'mech', 'cloth']] },
  melee: { dur: 0.7, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.12, 0.03, 0.02, 0.05, 0.2, 0.3, 0.4), wz(0.25, -0.03, -0.01, -0.18, -0.15, -0.15, -0.2), wz(0.7, 0, 0, 0, 0, 0, 0)], ev: [[0.23, 'meleeHit', 45]] },
};

// ======================================================================== REVOLVER
const revolverModel = {
  groups: { crane: { pivot: [-0.012, 0.074, -0.04] }, cyl: { parent: 'crane', pivot: [0.012, 0.0, 0.0] }, hammer: { pivot: [0, 0.085, 0.03] }, trigger: { pivot: [0, 0.05, -0.03] }, ejector: { parent: 'crane', pivot: [0.012, 0, -0.03] }, loader: { pivot: [0, 0, 0] } },
  parts: [
    // houten greep
    ['root', 'ex', { w: 0.034, bev: 0.006, pts: [[-0.008, 0.035], [0.032, 0.045], ['q', 0.058, 0.0, 0.055, -0.055], [0.01, -0.058], ['q', -0.012, -0.01, -0.008, 0.035]] }, [0, 0, 0], [0, 0, 0], 'wood'],
    ['root', 'cx', [0.004, 0.036], [0, 0.0, 0.025], [0, 0, 0], 'steel'], // greepschroef
    // frame met cilindervenster en trekkerbeugel
    ['root', 'ex', { w: 0.026, bev: 0.0025, pts: [[0.04, 0.098], ['q', 0.03, 0.108, 0.0, 0.106], [-0.075, 0.104], [-0.075, 0.05], [-0.06, 0.042], ['q', -0.06, 0.02, -0.045, 0.02], [-0.012, 0.022], [0.0, 0.03], [0.01, 0.036], [0.035, 0.042], ['q', 0.05, 0.06, 0.045, 0.08]],
      holes: [[[-0.066, 0.056], [-0.015, 0.056], [-0.015, 0.096], [-0.066, 0.096]], [[-0.046, 0.032], [-0.014, 0.03], [-0.01, 0.046], [-0.044, 0.048]]] }, [0, 0, 0], [0, 0, 0], 'steel'],
    ['root', 'rb', [0.012, 0.004, 0.02, 0.0015], [0, 0.107, 0.02], [0, 0, 0], 'dark'], // keep
    // loop met volle onderlug en ventilatierib
    ['root', 'la', [[0.0001, -0.074], [0.0095, -0.074], [0.0092, -0.215], [0.0001, -0.215]], [0, 0.085, 0], [0, 0, 0], 'steel'],
    ['root', 'rb', [0.017, 0.022, 0.14, 0.006], [0, 0.072, -0.145], [0, 0, 0], 'steel'],
    ['root', 'rb', [0.009, 0.006, 0.14, 0.002], [0, 0.096, -0.145], [0, 0, 0], 'steel'],
    ...Array.from({ length: 5 }, (_, i) => ['root', 'b', [0.0095, 0.003, 0.012], [0, 0.0955, -0.1 - i * 0.022], [0, 0, 0], 'dark']),
    ['root', 'ex', { w: 0.004, bev: 0.0006, pts: [[-0.196, 0.099], [-0.212, 0.099], [-0.212, 0.111], [-0.206, 0.111]] }, [0, 0, 0], [0, 0, 0], 'steel'], // korrel
    ['root', 'cz', [0.0046, 0.003], [0, 0.085, -0.216], [0, 0, 0], 'dark'],
    // cilinder: rotatieprofiel + groeven + patroonbodems
    ['cyl', 'la', [[0.0001, 0.021], [0.0172, 0.021], [0.019, 0.018], [0.019, -0.016], [0.017, -0.021], [0.0001, -0.021]], [0, 0, 0], [0, 0, 0], 'steel'],
    ...[0, 1, 2, 3, 4, 5].map((i) => ['cyl', 'rb', [0.006, 0.006, 0.026, 0.003], [Math.cos(i * PI / 3 + PI / 6) * 0.018, Math.sin(i * PI / 3 + PI / 6) * 0.018, -0.002], [0, 0, i * PI / 3 + PI / 6], 'dark']),
    ...[0, 1, 2, 3, 4, 5].map((i) => ['cyl', 'cz', [0.0055, 0.003], [Math.cos(i * PI / 3) * 0.011, Math.sin(i * PI / 3) * 0.011, 0.0215], [0, 0, 0], 'brass']),
    ['ejector', 'cz', [0.003, 0.03], [0, 0, -0.02], [0, 0, 0], 'steel'], ['ejector', 'cz', [0.0045, 0.006], [0, 0, -0.036], [0, 0, 0], 'steel'],
    ['hammer', 'ex', { w: 0.008, bev: 0.0008, pts: [[-0.004, -0.004], [0.004, -0.004], [0.008, 0.016], ['q', 0.012, 0.026, 0.0, 0.025], [-0.004, 0.014]] }, [0, 0, 0], [0, 0, 0], 'steel'],
    ['trigger', 'ex', { w: 0.006, bev: 0.0008, pts: [[0.003, 0.0], [-0.003, 0.0], ['q', -0.009, -0.012, -0.004, -0.022], [0.0005, -0.022], ['q', -0.004, -0.012, 0.003, 0.0]] }, [0, 0, 0], [0, 0, 0], 'steel'],
    ['loader', 'la', [[0.0001, 0.02], [0.012, 0.02], [0.018, 0.014], [0.018, 0.004], [0.0001, 0.004]], [0, 0, 0], [0, 0, 0], 'dark'], ...[0, 1, 2, 3, 4, 5].map((i) => ['loader', 'cz', [0.005, 0.03], [Math.cos(i * PI / 3) * 0.011, Math.sin(i * PI / 3) * 0.011, -0.012], [0, 0, 0], 'brass']),
  ],
  sockets: {
    grip: { g: 'root', p: [0, -0.002, 0.014], r: [-0.4, 0, 0] }, support: { g: 'root', p: [-0.006, -0.016, -0.002], r: [-0.4, 0.05, 0], curl: 1 },
    cylinder: { g: 'cyl', p: [-0.03, -0.0, 0], r: [-0.5, 0, 0], curl: 0.6 }, ejectorRod: { g: 'ejector', p: [0, -0.01, -0.04], ...OVER_B, curl: 0.3 },
    muzzle: { g: 'root', p: [0, 0.085, -0.22] }, sight: { g: 'root', p: [0, 0.112, 0.02] }, loaderHand: { g: 'root', p: [-0.012, 0.03, 0.06], r: [0, 0, 0] },
  },
  magTravel: 0, magDir: 'mag',
};
const revolverClips = {
  draw: pistolClips.draw, drawFirst: { ...pistolClips.draw, dur: 0.9, w: [wz(0, 0.05, -0.3, 0.08, -1.0, 0.3, 0.5), wz(0.4, 0, 0.01, 0, 0.05, 0.2, 0.3), wz(0.9, 0, 0, 0, 0, 0, 0)] }, holster: pistolClips.holster,
  reloadEmpty: {
    dur: 2.9,
    w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.25, -0.03, 0.03, 0.02, 0.2, 0.2, 0.6), wz(0.55, -0.03, 0.06, 0.03, 1.1, 0.1, 0.3), wz(0.95, -0.03, 0.06, 0.03, 1.15, 0.1, 0.3), wz(1.2, -0.03, 0.0, 0.02, -0.6, 0.2, 0.6), wz(2.3, -0.03, 0.0, 0.02, -0.6, 0.2, 0.6), wz(2.55, -0.01, 0.01, 0.0, 0.1, 0.05, 0.1), wz(2.9, 0, 0, 0, 0, 0, 0)],
    lh: [[0, 'support'], [0.22, 'cylinder'], [0.5, 'ejectorRod'], [0.92, 'ejectorRod'], [1.15, POUCH], [1.45, POUCH], [1.85, 'loaderHand'], [2.05, 'loaderHand'], [2.25, 'cylinder'], [2.45, 'support'], [2.9, 'support']],
    ch: { crane: [[0.22, 0], [0.35, 1], [2.3, 1], [2.4, 0]], ejector: [[0.6, 0], [0.75, 1], [0.85, 1], [0.92, 0]], loaderIn: [[1.85, 0], [2.0, 1]] },
    ev: [[0.25, 'mech', 'cylOpen'], [0.75, 'mech', 'eject'], [0.75, 'ejectAll'], [1.2, 'loaderShow'], [2.0, 'mech', 'shellIn'], [2.05, 'ammoIn'], [2.1, 'loaderDrop'], [2.38, 'mech', 'cylClose']],
  },
  inspect: { dur: 2.8, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.4, -0.06, 0.03, 0.05, 0.12, 1.0, 0.4), wz(1.1, -0.06, 0.035, 0.05, 0.15, 1.05, 0.42), wz(1.6, -0.03, 0.03, 0.03, 0.3, 0.2, 0.9), wz(2.3, -0.03, 0.03, 0.03, 0.3, 0.2, 0.95), wz(2.8, 0, 0, 0, 0, 0, 0)], lh: [[0, 'support'], [0.3, POUCH_LOW], [2.4, POUCH_LOW], [2.8, 'support']], ch: { cylSpin: [[1.6, 0], [2.3, 4]] }, ev: [[1.6, 'mech', 'turret'], [1.9, 'mech', 'turret'], [2.2, 'mech', 'turret']] },
  melee: pistolClips.melee,
};

// ======================================================================== GRANAATWERPER (break-action)
const glModel = {
  groups: { barrel: { pivot: [0, 0.03, -0.06] }, round: { parent: 'barrel', pivot: [0, 0.0, 0.02] }, trigger: { pivot: [0, -0.005, -0.012] }, handRound: { pivot: [0, 0, 0] } },
  parts: [
    ['root', 'b', [0.034, 0.088, 0.044], [0, -0.034, 0.01], [-0.35, 0, 0], 'polyTan'],
    ['root', 'b', [0.044, 0.06, 0.14], [0, 0.015, 0.0], [0, 0, 0], 'olive'], ['root', 'b', [0.04, 0.05, 0.24], [0, 0.0, 0.18], [0.06, 0, 0], 'polyTan'], ['root', 'b', [0.042, 0.1, 0.025], [0, -0.015, 0.3], [0, 0, 0], 'rubber'],
    ['barrel', 'cz', [0.026, 0.3], [0, 0, -0.15], [0, 0, 0], 'olive'], ['barrel', 'cz', [0.021, 0.002], [0, 0, -0.301], [0, 0, 0], 'dark'],
    ['barrel', 'b', [0.05, 0.03, 0.14], [0, -0.03, -0.17], [0, 0, 0], 'polyTan'],
    ['root', 'b', [0.008, 0.04, 0.006], [0, 0.065, -0.05], [0, 0, 0], 'dark'], ['root', 'b', [0.02, 0.012, 0.008], [0, 0.06, 0.06], [0, 0, 0], 'dark'],
    ['round', 'cz', [0.02, 0.1], [0, 0, -0.04], [0, 0, 0], 'brass'], ['round', 'cz', [0.019, 0.04, 0.008], [0, 0, -0.11], [0, 0, 0], 'olive'],
    ['trigger', 'b', [0.006, 0.02, 0.006], [0, -0.01, 0], [0.2, 0, 0], 'dark'],
    ['handRound', 'cz', [0.02, 0.1], [0, 0, 0], [0, 0, 0], 'brass'], ['handRound', 'cz', [0.019, 0.04, 0.008], [0, 0, -0.07], [0, 0, 0], 'olive'],
  ],
  sockets: {
    grip: { g: 'root', p: [0, -0.036, 0.014], r: [-0.35, 0, 0] }, support: { g: 'barrel', p: [0, -0.04, -0.17], ...SUPPORT_B, curl: 0.9 },
    breech: { g: 'barrel', p: [-0.01, -0.02, 0.06], r: [-1.3, 0, 0], curl: 0.6 }, muzzle: { g: 'barrel', p: [0, 0, -0.31] }, sight: { g: 'root', p: [0, 0.075, 0.06] },
  },
  magTravel: 0, magDir: 'mag',
};
const glClips = {
  draw: { dur: 0.6, w: [wz(0, 0.05, -0.3, 0.12, -0.9, 0.35, 0.5), wz(0.6, 0, 0, 0, 0, 0, 0)], lh: [[0, POUCH_LOW], [0.35, 'support'], [0.6, 'support']], ev: [[0, 'mech', 'cloth']] },
  holster: { dur: 0.45, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.45, 0.05, -0.32, 0.12, -0.9, 0.35, 0.5)], lh: [[0, 'support'], [0.25, POUCH_LOW], [0.45, POUCH_LOW]] },
  reloadEmpty: {
    dur: 2.3, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.3, 0, 0.04, 0.04, 0.35, 0.15, 0.3), wz(1.7, 0, 0.04, 0.04, 0.35, 0.15, 0.3), wz(1.85, 0, 0.06, 0.04, 0.2, 0.1, 0.2), wz(2.3, 0, 0, 0, 0, 0, 0)],
    lh: [[0, 'support'], [0.32, 'support'], [0.55, POUCH], [0.95, POUCH], [1.2, 'breech'], [1.42, 'breech'], [1.6, 'support'], [2.3, 'support']],
    ch: { break: [[0.25, 0], [0.45, 1], [1.62, 1], [1.78, 0]], round: [[1.2, -1], [1.38, 0]] },
    ev: [[0.28, 'mech', 'breakOpen'], [0.5, 'ejectShell'], [0.95, 'handRoundShow'], [1.2, 'handRoundHide'], [1.2, 'roundShow'], [1.38, 'mech', 'shellIn'], [1.38, 'ammoIn'], [1.78, 'mech', 'breakClose']],
  },
  inspect: { dur: 2.2, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.5, -0.03, 0.03, 0.04, 0.12, 0.55, 0.35), wz(1.5, -0.03, 0.03, 0.04, 0.14, 0.6, 0.38), wz(2.2, 0, 0, 0, 0, 0, 0)], lh: [[0, 'support'], [2.2, 'support']] },
  melee: shotgunClips.melee,
};

// ======================================================================== RAKETWERPER
const rocketModel = {
  groups: { rocket: { pivot: [0, 0.07, -0.42] }, handRocket: { pivot: [0, 0, 0] }, trigger: { pivot: [0, -0.005, -0.012] } },
  parts: [
    ['root', 'cz', [0.045, 1.0], [0, 0.07, -0.05], [0, 0, 0], 'olive'], ['root', 'cz', [0.052, 0.08, 0.045], [0, 0.07, 0.48], [0, 0, 0], 'olive'], ['root', 'cz', [0.05, 0.05], [0, 0.07, -0.53], [0, 0, 0], 'dark'],
    ['root', 'b', [0.034, 0.088, 0.044], [0, -0.034, 0.01], [-0.35, 0, 0], 'poly'], ['root', 'b', [0.03, 0.08, 0.04], [0, -0.01, -0.25], [-0.2, 0, 0], 'poly'],
    ['root', 'b', [0.04, 0.05, 0.1], [-0.06, 0.1, -0.12], [0, 0, 0], 'dark'], ['root', 'b', [0.006, 0.03, 0.006], [-0.06, 0.135, -0.16], [0, 0, 0], 'dot'],
    ['root', 'b', [0.06, 0.03, 0.2], [0, 0.02, 0.12], [0, 0, 0], 'poly'],
    ['rocket', 'cz', [0.04, 0.12, 0.004], [0, 0, -0.06], [0, 0, 0], 'olive'], ['rocket', 'cz', [0.04, 0.02], [0, 0, 0.0], [0, 0, 0], 'dark'],
    ['handRocket', 'cz', [0.04, 0.12, 0.004], [0, 0, -0.1], [0, 0, 0], 'olive'], ['handRocket', 'cz', [0.025, 0.3], [0, 0, 0.1], [0, 0, 0], 'dark'],
    ['trigger', 'b', [0.006, 0.02, 0.006], [0, -0.01, 0], [0.2, 0, 0], 'dark'],
  ],
  sockets: {
    grip: { g: 'root', p: [0, -0.036, 0.014], r: [-0.35, 0, 0] }, support: { g: 'root', p: [0, -0.012, -0.25], r: [-0.2, 0, 0], curl: 1 },
    tubeFront: { g: 'root', p: [0, 0.07, -0.7], r: [-1.57, 0, 0], curl: 0.8 }, muzzle: { g: 'root', p: [0, 0.07, -0.56] }, back: { g: 'root', p: [0, 0.07, 0.53] },
    sight: { g: 'root', p: [-0.06, 0.14, 0.0] },
  },
  magTravel: 0, magDir: 'mag',
};
const rocketClips = {
  draw: { dur: 0.9, w: [wz(0, 0.05, -0.35, 0.12, -0.9, 0.35, 0.5), wz(0.9, 0, 0, 0, 0, 0, 0)], lh: [[0, POUCH_LOW], [0.5, 'support'], [0.9, 'support']], ev: [[0, 'mech', 'cloth']] },
  holster: { dur: 0.6, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.6, 0.05, -0.35, 0.12, -0.9, 0.35, 0.5)], lh: [[0, 'support'], [0.3, POUCH_LOW], [0.6, POUCH_LOW]] },
  reloadEmpty: {
    dur: 3.0, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.4, 0.02, -0.12, 0.05, 0.45, 0.25, 0.15), wz(2.4, 0.02, -0.12, 0.05, 0.45, 0.25, 0.15), wz(3.0, 0, 0, 0, 0, 0, 0)],
    lh: [[0, 'support'], [0.3, 'support'], [0.7, POUCH], [1.1, POUCH], [1.6, 'tubeFront'], [2.1, 'tubeFront'], [2.45, 'support'], [3.0, 'support']],
    ch: { rocket: [[1.6, -1], [2.05, 0]] },
    ev: [[0.3, 'mech', 'cloth'], [1.0, 'handRocketShow'], [1.6, 'handRocketHide'], [1.6, 'roundShow'], [2.05, 'mech', 'rocketIn'], [2.05, 'ammoIn']],
  },
  inspect: { dur: 2.2, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.6, -0.02, 0.0, 0.03, 0.1, 0.3, 0.2), wz(1.6, -0.02, 0.0, 0.03, 0.12, 0.32, 0.22), wz(2.2, 0, 0, 0, 0, 0, 0)], lh: [[0, 'support'], [2.2, 'support']] },
};

// ======================================================================== GRANATEN / MES / C4
const grenadeModel = (color, kind) => ({
  groups: { nade: { pivot: [0, 0, 0] }, pin: { parent: 'nade', pivot: [0.0, 0.05, -0.012] }, spoon: { parent: 'nade', pivot: [0.012, 0.045, 0] } },
  parts: kind === 'frag'
    ? [['nade', 's', [0.033], [0, 0, 0], [0, 0, 0], color], ['nade', 'cy', [0.012, 0.025], [0, 0.038, 0], [0, 0, 0], 'steel'], ['spoon', 'b', [0.008, 0.07, 0.016], [0.022, -0.03, 0], [0, 0, -0.15], 'steel'], ['pin', 't', [0.011, 0.0018], [0, 0, -0.01], [0, PI / 2, 0], 'steel']]
    : [['nade', 'cy', [0.03, 0.11], [0, -0.01, 0], [0, 0, 0], color], ['nade', 'cy', [0.012, 0.02], [0, 0.052, 0], [0, 0, 0], 'steel'], ['spoon', 'b', [0.008, 0.09, 0.016], [0.022, -0.04, 0], [0, 0, -0.1], 'steel'], ['pin', 't', [0.011, 0.0018], [0, 0, -0.01], [0, PI / 2, 0], 'steel']],
  sockets: { grip: { g: 'nade', p: [-0.01, 0, 0.004], r: [-0.1, 0, 0] }, pin: { g: 'pin', p: [-0.01, 0.0, -0.02], ...OVER_B, curl: 0.5 }, support: { g: 'nade', p: [-0.03, -0.02, 0], r: [-0.1, 0.1, 0], curl: 0.6 }, sight: { g: 'nade', p: [0, 0.1, 0.1] }, muzzle: { g: 'nade', p: [0, 0.05, -0.05] } },
  magTravel: 0, magDir: 'mag',
});
const grenadeClips = {
  draw: { dur: 0.45, w: [wz(0, 0.04, -0.3, 0.05, -0.8, 0, 0), wz(0.45, 0, 0, 0, 0, 0, 0)], lh: [[0, POUCH_LOW], [0.45, POUCH_LOW]], ev: [[0, 'mech', 'cloth']] },
  holster: { dur: 0.3, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.3, 0.04, -0.3, 0.05, -0.8, 0, 0)], lh: [[0, POUCH_LOW], [0.3, POUCH_LOW]] },
  pull: {
    dur: 0.55, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.2, -0.06, 0.04, 0.02, 0.2, 0.3, 0.5), wz(0.4, -0.05, 0.04, 0.02, 0.2, 0.3, 0.5), wz(0.55, -0.02, 0.06, 0.04, 0.1, 0.1, 0.2)],
    lh: [[0, POUCH_LOW], [0.2, 'pin'], [0.3, 'pin'], [0.48, [-0.25, -0.12, -0.35, 0, 0, 0.3]], [0.55, [-0.25, -0.12, -0.35, 0, 0, 0.3]]],
    ch: { pinOut: [[0.3, 0], [0.42, 1]] }, ev: [[0.3, 'pinHand'], [0.36, 'mech', 'pin'], [0.5, 'pinDrop']],
  },
  hold: { dur: 99, w: [wz(0, -0.02, 0.06, 0.04, 0.1, 0.1, 0.2)], lh: [[0, [-0.25, -0.12, -0.35, 0, 0, 0.3]]] },
  throw: { dur: 0.6, w: [wz(0, -0.02, 0.06, 0.04, 0.1, 0.1, 0.2), wz(0.12, 0.06, 0.14, 0.14, 0.8, 0.1, 0.1), wz(0.24, 0.02, -0.05, -0.3, -0.9, 0, 0), wz(0.35, 0.05, -0.4, -0.1, -1.2, 0, 0), wz(0.6, 0.05, -0.4, -0.1, -1.2, 0, 0)], lh: [[0, [-0.25, -0.12, -0.35, 0, 0, 0.3]], [0.2, [-0.2, -0.02, -0.45, 0, 0, 0.3]], [0.6, POUCH_LOW]], ev: [[0.2, 'release'], [0.2, 'mech', 'swish']] },
  underhand: { dur: 0.55, w: [wz(0, -0.02, 0.06, 0.04, 0.1, 0.1, 0.2), wz(0.15, 0.02, -0.15, 0.08, -0.6, 0, 0), wz(0.3, 0.0, -0.05, -0.25, 0.6, 0, 0), wz(0.55, 0.05, -0.4, -0.1, -1.2, 0, 0)], lh: [[0, [-0.25, -0.12, -0.35, 0, 0, 0.3]], [0.55, POUCH_LOW]], ev: [[0.26, 'release'], [0.26, 'mech', 'swish']] },
};
const knifeModel = {
  groups: {},
  parts: [
    ['root', 'ex', { w: 0.024, bev: 0.004, pts: [[0.016, -0.055], [0.016, 0.055], [-0.018, 0.055], ['q', -0.023, 0.04, -0.016, 0.03], ['q', -0.023, 0.015, -0.016, 0.005], ['q', -0.023, -0.01, -0.016, -0.02], ['q', -0.025, -0.04, -0.018, -0.055]] }, [0, 0, 0], [0, 0, 0], 'polyGrip'],
    ['root', 'rb', [0.03, 0.012, 0.038, 0.004], [0, -0.06, -0.001], [0, 0, 0], 'steel'], // pommel
    ['root', 'rb', [0.05, 0.008, 0.042, 0.003], [0, 0.058, -0.003], [0, 0, 0], 'dark'], // stootplaat
    ['root', 'ex', { w: 0.005, bev: 0.0016, pts: [[0.013, 0.062], [0.013, 0.19], ['q', 0.012, 0.215, 0.004, 0.225], [-0.004, 0.258], ['q', -0.018, 0.235, -0.021, 0.2], [-0.021, 0.062]] }, [0, 0, 0], [0, 0, 0], 'knife'],
    ['root', 'b', [0.0054, 0.1, 0.004], [0, 0.135, 0.004], [0, 0, 0], 'dark'], // bloedgroef
    ...Array.from({ length: 7 }, (_, i) => ['root', 'b', [0.0052, 0.003, 0.004], [0, 0.07 + i * 0.006, 0.0135], [0, 0, 0], 'knife']), // rugzaag
  ],
  sockets: { grip: { g: 'root', p: [-0.006, 0, 0.0], r: [0, 0, 0] }, sight: { g: 'root', p: [0, 0.2, 0.2] }, muzzle: { g: 'root', p: [0, 0.25, 0] } },
  magTravel: 0, magDir: 'mag',
};
const knifeClips = {
  draw: { dur: 0.4, w: [wz(0, 0.05, -0.3, 0.05, -1.0, 0, 0), wz(0.25, 0, 0.01, 0, 0.1, 0, 0), wz(0.4, 0, 0, 0, 0, 0, 0)], lh: [[0, POUCH_LOW], [0.4, POUCH_LOW]], ev: [[0.05, 'mech', 'swish']] },
  drawFirst: { dur: 1.3, w: [wz(0, 0.05, -0.3, 0.05, -1.0, 0, 0), wz(0.3, 0, 0.02, 0, 0.1, 0, 0), wz(0.55, 0, 0.03, 0, 0.1, 0, 3.2), wz(0.85, 0, 0.03, 0, 0.1, 0, 6.28), wz(1.3, 0, 0, 0, 0, 0, 6.28)], lh: [[0, POUCH_LOW], [1.3, POUCH_LOW]], ev: [[0.05, 'mech', 'swish'], [0.4, 'mech', 'swish']] },
  holster: { dur: 0.3, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.3, 0.05, -0.3, 0.05, -1.0, 0, 0)], lh: [[0, POUCH_LOW], [0.3, POUCH_LOW]] },
  stab: { dur: 0.5, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.08, 0.01, -0.01, 0.06, 0.1, 0, 0), wz(0.16, -0.06, 0.05, -0.32, -1.3, 0.2, 0), wz(0.26, -0.05, 0.04, -0.28, -1.25, 0.2, 0), wz(0.5, 0, 0, 0, 0, 0, 0)], ev: [[0.06, 'mech', 'swish'], [0.16, 'knifeHit', 55]] },
  slash: { dur: 0.95, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.32, 0.18, 0.1, 0.1, 0.2, -0.6, -1.2), wz(0.46, -0.2, -0.05, -0.25, -0.4, 0.8, -1.6), wz(0.6, -0.25, -0.1, -0.15, -0.5, 0.9, -1.7), wz(0.95, 0, 0, 0, 0, 0, 0)], ev: [[0.36, 'mech', 'swish'], [0.45, 'knifeHit', 110]] },
  inspect: { dur: 2.4, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.4, -0.06, 0.04, 0.04, 0.3, 1.2, 0.3), wz(1.0, -0.06, 0.04, 0.04, 0.3, 1.25, 0.3), wz(1.4, -0.06, 0.04, 0.04, 0.3, -1.6, -0.3), wz(1.9, -0.06, 0.04, 0.04, 0.3, -1.65, -0.3), wz(2.4, 0, 0, 0, 0, 0, 0)], lh: [[0, POUCH_LOW], [2.4, POUCH_LOW]] },
};
const c4Model = {
  groups: { det: { pivot: [0, 0, 0] } },
  parts: [['root', 'b', [0.07, 0.04, 0.12], [0.01, 0.0, -0.02], [0, 0, 0], 'c4'], ['root', 'b', [0.072, 0.008, 0.08], [0.01, 0.024, -0.02], [0, 0, 0], 'olive'], ['root', 'b', [0.012, 0.008, 0.012], [0.03, 0.03, -0.06], [0, 0, 0], 'red'],
    ['det', 'b', [0.03, 0.09, 0.025], [0, 0, 0], [0, 0, 0], 'dark'], ['det', 'b', [0.01, 0.01, 0.01], [0, 0.05, 0], [0, 0, 0], 'red'], ['det', 'cy', [0.003, 0.06], [0.008, 0.07, 0], [0, 0, 0], 'steel']],
  sockets: { grip: { g: 'root', p: [0.0, -0.01, 0.02], r: [-0.3, 0, -0.2] }, support: { g: 'det', p: [0, -0.01, 0], r: [-0.2, 0, 0], curl: 0.8 }, sight: { g: 'root', p: [0, 0.1, 0.15] }, muzzle: { g: 'root', p: [0, 0.03, -0.1] } },
  magTravel: 0, magDir: 'mag',
};
const c4Clips = {
  draw: { dur: 0.5, w: [wz(0, 0.04, -0.3, 0.05, -0.8, 0, 0), wz(0.5, 0, 0, 0, 0, 0, 0)], ev: [[0, 'mech', 'cloth']] },
  holster: { dur: 0.3, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.3, 0.04, -0.3, 0.05, -0.8, 0, 0)] },
  place: { dur: 0.65, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.22, -0.02, -0.02, -0.25, -0.4, 0, 0), wz(0.32, -0.02, -0.06, -0.3, -0.5, 0, 0), wz(0.4, 0.02, -0.3, 0.0, -1.0, 0, 0), wz(0.65, 0, 0, 0, 0, 0, 0)], ev: [[0.28, 'placeC4'], [0.4, 'c4Show']] },
  detonate: { dur: 0.4, w: [wz(0, 0, 0, 0, 0, 0, 0), wz(0.12, -0.01, 0.02, 0.0, 0.0, 0, 0.06), wz(0.4, 0, 0, 0, 0, 0, 0)], ev: [[0.12, 'mech', 'beep'], [0.15, 'detonate']] },
};

// ======================================================================== STATS
const recoilPattern = (n, up, drift) => Array.from({ length: n }, (_, i) => [up * (1 - Math.min(0.45, i * 0.025)), Math.sin(i * 0.55) * drift + (i > 8 ? drift * 0.6 : 0)]);

export const WEAPONS = {
  pistol: {
    id: 'pistol', kind: 'gun', name: 'Vektor P9', cls: 'Pistool', slot: 'sec', icon: 'P',
    rpm: 450, modes: ['semi'], mag: 15, reserve: 120, speed: 375, bulletMass: 0.008, drag: 0.0016, damage: 34, pen: 1, impulse: 26,
    spread: { hip: 0.03, ads: 0.0015, move: 1.8, jump: 4, bloom: 0.008 }, adsTime: 0.16, sprintToFire: 0.12, weight: 0.8,
    recoil: { pattern: recoilPattern(15, 0.022, 0.004), rand: 0.006, kick: 0.034, rot: 0.22, roll: 0.06, side: 0.005 },
    hip: [0.105, -0.13, -0.4, 0, 0.03, 0], sprint: [-0.04, -0.06, 0.06, -0.8, 0.35, 0.25], tac: [-0.02, 0.0, 0.07, 1.15, 0.25, 0.25],
    adsEye: 0.42, adsFov: 0.86, zero: 25, sightH: 0.03, sound: { crack: 1.15, boom: 0.95, body: 0.85, tailLen: 0.8 },
    casing: 'small', slideLock: true, model: pistolModel, channels: pistolChannels, clips: pistolClips, lhDefault: 'support', stats: [30, 85, 35, 55],
  },
  sniper: {
    id: 'sniper', kind: 'bolt', name: 'Halden R7', cls: 'Sniper (bolt-action)', slot: 'primary', icon: 'S',
    rpm: 60, modes: ['bolt'], mag: 5, reserve: 40, speed: 830, bulletMass: 0.0113, drag: 0.00064, damage: 95, pen: 1.6, impulse: 22,
    spread: { hip: 0.06, ads: 0.0002, move: 3, jump: 6, bloom: 0 }, adsTime: 0.38, sprintToFire: 0.35, weight: 6.2,
    recoil: { pattern: [[0.06, 0.008]], rand: 0.012, kick: 0.07, rot: 0.2, roll: 0.12, side: 0.006 },
    hip: [0.12, -0.15, -0.43, 0, 0.02, 0], sprint: [0.03, -0.08, 0.04, -0.35, 0.65, 0.45], tac: [0.0, -0.05, 0.05, 0.9, 0.4, 0.2],
    adsEye: 0.09, adsFov: 0.9, scope: { min: 4, max: 8, step: 1, fov: 8 }, zeros: [100, 200, 300, 400], zero: 100, sightH: 0.07,
    sound: { crack: 0.9, boom: 0.7, body: 1.4, tailLen: 1.6 }, casing: 'large', model: sniperModel, channels: sniperChannels, clips: sniperClips, lhDefault: 'support', stats: [95, 10, 95, 20],
  },
  ar: rifleDef('ar', { stats: { name: 'KR-5 Talon', cls: 'Assault rifle', slot: 'primary', icon: 'AR', rpm: 760, modes: ['auto', 'semi'], mag: 30, reserve: 210, speed: 880, bulletMass: 0.004, drag: 0.0011, damage: 30, pen: 1.2, impulse: 30, spread: { hip: 0.045, ads: 0.0012, move: 2, jump: 4, bloom: 0.004 }, adsTime: 0.24, sprintToFire: 0.2, weight: 3.4, recoil: { pattern: recoilPattern(30, 0.0105, 0.0035), rand: 0.0025, kick: 0.022, rot: 0.05, roll: 0.04, side: 0.003 }, hip: [0.11, -0.14, -0.37, 0, 0.02, 0], sprint: [0.02, -0.07, 0.03, -0.35, 0.7, 0.5], tac: [0.0, -0.04, 0.05, 1.0, 0.4, 0.2], adsEye: 0.24, adsFov: 0.8, zero: 100, sightH: 0.065, sound: { crack: 1.0, boom: 0.85, body: 1.0, tailLen: 1.1 }, stats: [45, 70, 70, 60] }, barrel: 0.36, sight: 'dot', mag: 'curved' }),
  br: rifleDef('br', { stats: { name: 'Ostra BR-8', cls: 'Battle rifle', slot: 'primary', icon: 'BR', rpm: 600, modes: ['semi', 'auto'], mag: 20, reserve: 140, speed: 820, bulletMass: 0.0097, drag: 0.00075, damage: 48, pen: 1.5, impulse: 26, spread: { hip: 0.05, ads: 0.001, move: 2.2, jump: 4, bloom: 0.006 }, adsTime: 0.3, sprintToFire: 0.25, weight: 4.4, recoil: { pattern: recoilPattern(20, 0.019, 0.006), rand: 0.004, kick: 0.035, rot: 0.08, roll: 0.07, side: 0.005 }, hip: [0.115, -0.145, -0.38, 0, 0.02, 0], sprint: [0.02, -0.07, 0.03, -0.35, 0.7, 0.5], tac: [0.0, -0.04, 0.05, 1.0, 0.4, 0.2], adsEye: 0.26, adsFov: 0.82, zero: 200, sightH: 0.065, sound: { crack: 0.9, boom: 0.75, body: 1.25, tailLen: 1.4 }, casing: 'large', stats: [65, 55, 80, 45] }, barrel: 0.46, sight: 'irons', mag: 'straight', color: 'wood', hg: 0.32, casing: 'large', animScale: 1.1 }),
  smg: rifleDef('smg', { stats: { name: 'Wasp 9', cls: 'SMG', slot: 'primary', icon: 'SMG', rpm: 950, modes: ['auto', 'burst', 'semi'], mag: 32, reserve: 256, speed: 400, bulletMass: 0.008, drag: 0.0016, damage: 25, pen: 0.9, impulse: 24, spread: { hip: 0.035, ads: 0.002, move: 1.4, jump: 3, bloom: 0.003 }, adsTime: 0.18, sprintToFire: 0.14, weight: 2.4, recoil: { pattern: recoilPattern(32, 0.0065, 0.003), rand: 0.0025, kick: 0.016, rot: 0.035, roll: 0.03, side: 0.003 }, hip: [0.1, -0.13, -0.34, 0, 0.02, 0], sprint: [0.02, -0.07, 0.03, -0.4, 0.65, 0.5], tac: [0.0, -0.03, 0.05, 1.1, 0.35, 0.2], adsEye: 0.23, adsFov: 0.84, zero: 50, sightH: 0.06, sound: { crack: 1.2, boom: 1.0, body: 0.8, tailLen: 0.8 }, stats: [25, 95, 30, 80] }, barrel: 0.16, hg: 0.16, recv: 0.22, sight: 'dot', mag: 'stick', chSide: true, vertGrip: true, animScale: 0.9 }),
  lmg: rifleDef('lmg', { stats: { name: 'Anvil L-50', cls: 'LMG', slot: 'primary', icon: 'LMG', rpm: 700, modes: ['auto'], mag: 100, reserve: 400, speed: 900, bulletMass: 0.004, drag: 0.0011, damage: 32, pen: 1.3, impulse: 30, spread: { hip: 0.07, ads: 0.0018, move: 2.6, jump: 5, bloom: 0.005 }, adsTime: 0.42, sprintToFire: 0.35, weight: 8.0, recoil: { pattern: recoilPattern(40, 0.0085, 0.005), rand: 0.004, kick: 0.02, rot: 0.04, roll: 0.05, side: 0.004 }, hip: [0.12, -0.16, -0.39, 0, 0.02, 0], sprint: [0.03, -0.1, 0.03, -0.3, 0.7, 0.5], tac: [0.0, -0.06, 0.05, 0.8, 0.4, 0.2], adsEye: 0.26, adsFov: 0.82, zero: 200, sightH: 0.065, sound: { crack: 0.95, boom: 0.9, body: 1.1, tailLen: 1.3 }, stats: [50, 70, 90, 15] }, barrel: 0.5, hg: 0.3, recv: 0.32, sight: 'dot', mag: 'box', lmg: true, color: 'olive', animScale: 1.15 }),
  dmr: rifleDef('dmr', { stats: { name: 'Lancet DMR', cls: 'DMR (semi-auto)', slot: 'primary', icon: 'DMR', rpm: 300, modes: ['semi'], mag: 10, reserve: 80, speed: 840, bulletMass: 0.0097, drag: 0.0007, damage: 62, pen: 1.5, impulse: 24, spread: { hip: 0.05, ads: 0.0005, move: 2.5, jump: 5, bloom: 0.002 }, adsTime: 0.32, sprintToFire: 0.26, weight: 4.8, recoil: { pattern: recoilPattern(10, 0.024, 0.006), rand: 0.005, kick: 0.04, rot: 0.08, roll: 0.06, side: 0.005 }, hip: [0.115, -0.145, -0.38, 0, 0.02, 0], sprint: [0.02, -0.07, 0.03, -0.35, 0.7, 0.5], tac: [0.0, -0.04, 0.05, 1.0, 0.4, 0.2], adsEye: 0.1, adsFov: 0.86, scope: { min: 3.5, max: 3.5, step: 0, fov: 7 }, zero: 200, zeros: [100, 200, 300], sightH: 0.07, sound: { crack: 0.9, boom: 0.75, body: 1.3, tailLen: 1.5 }, casing: 'large', stats: [70, 30, 90, 35] }, barrel: 0.5, sight: 'scope', mag: 'straight', color: 'polyTan', hg: 0.32, casing: 'large', animScale: 1.1 }),
  shotgun: {
    id: 'shotgun', kind: 'pump', name: 'Bulwark 12', cls: 'Shotgun (pump)', slot: 'primary', icon: 'SG',
    rpm: 75, modes: ['pump'], mag: 7, reserve: 56, speed: 400, bulletMass: 0.0035, drag: 0.0035, damage: 19, pellets: 9, pelletSpread: 0.045, pen: 0.6, impulse: 22,
    spread: { hip: 0.02, ads: 0.0, move: 1.2, jump: 2, bloom: 0 }, adsTime: 0.26, sprintToFire: 0.22, weight: 3.6,
    recoil: { pattern: [[0.075, 0.01]], rand: 0.015, kick: 0.08, rot: 0.22, roll: 0.12, side: 0.008 },
    hip: [0.11, -0.14, -0.38, 0, 0.02, 0], sprint: [0.02, -0.07, 0.03, -0.35, 0.7, 0.5], tac: [0.0, -0.04, 0.05, 1.0, 0.4, 0.2],
    adsEye: 0.26, adsFov: 0.86, zero: 25, sightH: 0.035, sound: { crack: 0.75, boom: 1.25, body: 1.5, tailLen: 1.3 }, casing: 'shell',
    model: shotgunModel, channels: { pump: ['pump', 'p', 'z', 0.09], bolt: ['bolt', 'p', 'z', 0.06], trigger: ['trigger', 'r', 'x', 0.3] }, clips: shotgunClips, lhDefault: 'pump', stats: [90, 15, 15, 40],
  },
  revolver: {
    id: 'revolver', kind: 'revolver', name: 'Ox .44', cls: 'Revolver', slot: 'sec', icon: 'RV',
    rpm: 160, modes: ['semi'], mag: 6, reserve: 48, speed: 440, bulletMass: 0.0155, drag: 0.0013, damage: 60, pen: 1.3, impulse: 26,
    spread: { hip: 0.035, ads: 0.0012, move: 2, jump: 4, bloom: 0.012 }, adsTime: 0.2, sprintToFire: 0.15, weight: 1.3,
    recoil: { pattern: [[0.06, 0.006]], rand: 0.01, kick: 0.05, rot: 0.42, roll: 0.08, side: 0.006 },
    hip: [0.105, -0.13, -0.4, 0, 0.03, 0], sprint: [-0.04, -0.06, 0.06, -0.8, 0.35, 0.25], tac: [-0.02, 0.0, 0.07, 1.15, 0.25, 0.25],
    adsEye: 0.44, adsFov: 0.86, zero: 25, sightH: 0.035, sound: { crack: 1.0, boom: 1.2, body: 1.2, tailLen: 1.2 }, casing: 'small',
    model: revolverModel, channels: { crane: ['crane', 'r', 'z', 1.25], ejector: ['ejector', 'p', 'z', 0.03], hammer: ['hammer', 'r', 'x', 0.9], trigger: ['trigger', 'r', 'x', 0.35], loaderIn: ['loader', 'p', 'z', 0] }, clips: revolverClips, lhDefault: 'support', stats: [65, 30, 40, 50],
  },
  gl: {
    id: 'gl', kind: 'break', name: 'Pelican 40', cls: 'Granaatwerper', slot: 'primary', icon: 'GL',
    rpm: 60, modes: ['contact', 'timed'], mag: 1, reserve: 18, speed: 76, weight: 3.0, adsTime: 0.3, sprintToFire: 0.25,
    spread: { hip: 0.01, ads: 0.002, move: 1.2, jump: 2, bloom: 0 }, recoil: { pattern: [[0.07, 0.0]], rand: 0.01, kick: 0.06, rot: 0.25, roll: 0.06, side: 0.004 },
    hip: [0.12, -0.15, -0.39, 0, 0.02, 0], sprint: [0.02, -0.07, 0.03, -0.35, 0.7, 0.5], tac: [0.0, -0.04, 0.05, 1.0, 0.4, 0.2],
    adsEye: 0.28, adsFov: 0.9, sound: { crack: 0.4, boom: 1.4, body: 0.8, tailLen: 0.6 },
    model: glModel, channels: { break: ['barrel', 'r', 'x', -0.65], round: ['round', 'p', 'z', 0.12], trigger: ['trigger', 'r', 'x', 0.3] }, clips: glClips, lhDefault: 'support', stats: [85, 10, 50, 40],
  },
  rocket: {
    id: 'rocket', kind: 'rocket', name: 'Hammerhead RL', cls: 'Raketwerper', slot: 'primary', icon: 'RL',
    rpm: 30, modes: ['single'], mag: 1, reserve: 8, weight: 7.5, adsTime: 0.45, sprintToFire: 0.4,
    spread: { hip: 0.01, ads: 0.001, move: 1.2, jump: 2, bloom: 0 }, recoil: { pattern: [[0.03, 0.0]], rand: 0.01, kick: 0.07, rot: 0.06, roll: 0.03, side: 0.004 },
    hip: [0.14, -0.12, -0.22, 0, 0, 0], sprint: [0.06, -0.12, 0.08, -0.4, 0.4, 0.3], tac: [0.06, -0.12, 0.08, -0.4, 0.4, 0.3],
    adsEye: 0.24, adsFov: 0.82, sound: { crack: 0.5, boom: 1.4, body: 1.6, tailLen: 1.8 },
    model: rocketModel, channels: { rocket: ['rocket', 'p', 'z', 0.35], trigger: ['trigger', 'r', 'x', 0.3] }, clips: rocketClips, lhDefault: 'support', stats: [100, 5, 70, 10],
  },
  knife: { id: 'knife', kind: 'knife', name: 'Talon mes', cls: 'Melee', slot: 'melee', icon: 'K', weight: 0.3, adsTime: 0.2, sprintToFire: 0.05, hip: [0.12, -0.15, -0.37, 0.5, -0.2, -0.3], sprint: [0, -0.04, 0.04, -0.3, 0, 0], tac: [0, -0.04, 0.04, -0.3, 0, 0], adsEye: 0.42, model: knifeModel, channels: {}, clips: knifeClips, lhDefault: POUCH_LOW, stats: [60, 70, 5, 95] },
  c4: { id: 'c4', kind: 'c4', name: 'Breach-lading', cls: 'C4 / remote explosive', slot: 'equip', icon: 'C4', mag: 4, reserve: 4, weight: 1, adsTime: 0.2, sprintToFire: 0.1, hip: [0.12, -0.16, -0.39, 0.2, 0, 0], sprint: [0, -0.06, 0.04, -0.4, 0, 0], tac: [0, -0.06, 0.04, -0.4, 0, 0], adsEye: 0.42, model: c4Model, channels: {}, clips: c4Clips, lhDefault: 'support', stats: [100, 5, 20, 40] },
};
const nade = (id, name, color, kind, fuse, desc) => ({ id, kind: 'grenade', type: id, name, cls: 'Granaat — ' + desc, slot: 'nade', icon: id[0].toUpperCase(), mag: 1, reserve: 6, weight: 0.5, adsTime: 0.2, sprintToFire: 0.1, fuse, hip: [0.13, -0.15, -0.37, 0, 0, 0], sprint: [0, -0.06, 0.05, -0.4, 0, 0], tac: [0, -0.06, 0.05, -0.4, 0, 0], adsEye: 0.42, model: grenadeModel(color, kind), channels: { pinOut: ['pin', 'p', 'x', -0.04] }, clips: grenadeClips, lhDefault: POUCH_LOW, stats: [id === 'frag' ? 95 : 30, 10, 30, 50] });
Object.assign(WEAPONS, {
  frag: nade('frag', 'M-7 Fragmentatie', 'green', 'frag', 3.5, 'fragmentatie'),
  smoke: nade('smoke', 'S-2 Rook', 'white', 'can', 1.6, 'rook'),
  flash: nade('flash', 'F-9 Flashbang', 'dark', 'can', 1.8, 'flashbang'),
  incendiary: nade('incendiary', 'I-4 Brandgranaat', 'red', 'can', 0, 'brand (contact)'),
});
export const ORDER = ['pistol', 'sniper', 'ar', 'br', 'smg', 'shotgun', 'lmg', 'dmr', 'revolver', 'rocket', 'gl', 'frag', 'smoke', 'flash', 'incendiary', 'knife', 'c4'];
export const POUCH_POS = POUCH;
