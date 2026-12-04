// Sample data for the local mock. The repo is public: names, models and photos
// come from the public catalog, every price here is made up.

/** [sector, family, name, model, unit, pack, price, is_new, photo file in product-images/price-list/] */
export const SAMPLE_ITEMS = [
  ["Iluminación", "Beam Pro", "PROFILE 1000w LED ALTO BRILLO", "SPL-PRO-1000HB", "", "Flight case · 1 u.", 900, false, "f-00-00.webp"],
  ["Iluminación", "Beam y profile", "PROFILE 700 LED IP65", "SPL-LED-M700BSWF IP", "por flight case de 2 u.", "Flight case · 2 u.", 1250, false, "f-00-04.webp"],
  ["Láser", "Láser", "Láser RGB 50W IP67 C/FB4", "SPL-RGB-5001 IP", "", "Flight case · 1 u.", 1600, false, "f-01-08.webp"],
  ["Iluminación", "Wash móvil", "MINI BEE EYE 7*40 LINEA ZC", "ZC-W740", "", "", 1950, false, "f-02-01.webp"],
  ["Iluminación", "Strobo", "STROBO 3000 IP65 MOVIL", "SPL-LED-3000IP", "por flight case de 4 u.", "Flight case · 4 u.", 2300, false, "f-03-08.webp"],
  ["Iluminación", "Par y COB", "PAR LED COB 200W", "SPL-LED-200W", "por flight case de 8 u.", "Flight case · 8 u.", 2650, false, "f-04-01.webp"],
  ["Iluminación", "Serie estudio", "STUDIO PANEL LED 1600W RGB", "SPL-LED-1600W", "por flight case de 2 u.", "Flight case · 2 u.", 3000, false, "f-05-02.webp"],
  ["Iluminación", "Luces de efecto", "KIT 3 MOTORES DMX -ARO 24 LED *40W RGB", "KINECTIC-BMS", "", "", 3350, true, "f-05-13.webp"],
  ["Otros", "Extra", "EXTRA GOBO 481CMY", "GOBO-481CMY", "por kit", "", null, false, "f-06-06.webp"],
  ["Máquinas de efectos", "Máquinas de efectos", "LIQUIDO HAZE PARA AHM (EXCLUSIVO)", "AHM-LIQUIDO", "", "", 4050, false, "f-06-08.webp"],
  ["Consolas", "Consolas DMX", "NPU", "DMX-NPU001", "", "Flight case · 1 u.", 4400, false, "f-07-09.webp"],
  ["Main power", "Main power", "MAIN POWER 48 CANALES SOCAPEX", "DG-48SPX", "", "", 4750, true, "f-08-09.webp"],
  ["Otros", "Otros", "COBERTOR P/LLUVIA N°13", "GY-13", "", "", null, false, "f-09-18.webp"],
  ["Pantallas LED", "Pantalla tótem", "PANTALLA TOTEM P1.86 INDOOR", "TOTEM-P1.86", "", "", 5450, false, "f-11-06.webp"],
  ["Pantallas LED", "Pantalla outdoor", "OUTDOOR P2.97 RECTA 50X100 *6U", "P2.97-50100 IP", "", "Flight case · 6 u. · 3 m²", 5800, true, "f-11-08.webp"],
  ["Pantallas LED", "Pantalla indoor", "INDOOR P3.91 50X100 *6U", "P3.91-50100", "por flight case de 6 u.", "Flight case · 6 u. · 3 m²", 6150, false, "f-11-19.webp"],
  ["Pantallas LED", "Procesadores", "PROCESADOR HD-P601 C/SENDING", "HD-P601", "", "", 6500, false, "f-12-02.webp"],
  ["Sonido", "Sonido", "KIT BRILLIANT", "TASSO-T1", "", "", 6850, false, "tasso-t1.webp"],
  ["Estructuras", "Motores y aparejos", "BLE D8+ 2T/30M 380V", "BLE D8+/2T", "", "Flight case · 1 u.", 7200, false, "f-12-11.webp"],
  ["Estructuras", "Truss", "TRUSS BLACK*2MM 294*294*3000", "TS294B-3000", "", "", 7550, false, "f-13-00.webp"],
  ["Estructuras", "Accesorios de truss", "CASE PPU*4U", "PPU-4U", "", "", 7900, false, "f-15-02.webp"],
  ["Estructuras", "Truss Prolyte", "TRUSS BLACK*3MM 294*294*3000", "PL294B-3000", "", "", 8250, false, "f-15-11.webp"],
]

export const SAMPLE_LINKS = [
  { label: 'Rental Escenarios BA', days: 5, revoked: false },
  { label: 'Distribuidor Norte', days: 2, revoked: false },
  { label: 'Productora Lumen', days: 9, revoked: false },
  { label: 'Club Mendoza Eventos', days: 20, revoked: true },
]
