// ============================================================================
//  VZPOMÍNKOVÁ CESTA — jediné místo s texty (startovní obrazovka).
//  Ve hře samotné žádné texty nejsou — příběh vypráví jen svět a vzpomínky.
// ============================================================================
export const CONFIG = {
  pageTitle: 'Vzpomínková cesta',
  startTitle: 'MY DVA',
  startControls: [
    '🕹️ Mobil: Joystick — chůze',
    '⌨️ PC: šipky / WASD — chůze',
    '👆 Klikání — interakce',
  ],
  startButton: 'Začít',
  endTitle: 'Šťastné a veselé Vánoce ❤️',
  soundOn: 'Zvuk: zap',
  soundOff: 'Zvuk: vyp',
};

// Krátké nápovědy questu (zobrazí se nahoře při přiblížení k cíli).
export const HINTS = {
  climb: 'Vylez na Javorník',
  concert: 'Brno Gymnasia Cantant',
  tram: 'Klikni na šalinu',
  rain: 'Dojdi k lavičce',
  ghost: 'Zažeň ducha od dveří',
  carParts: 'Najdi klíč',
  carFix: 'Klikni na auto',
  xmas: 'Dojdi ke stromku',
  slide: 'Sejdi z kopce',
};

// Šest zastavení na cestě (pořadí = pořadí vzpomínek).
export const ZONES = [
  { id: 'hora', name: 'Velký Javorník', theme: 'winter', x: 8, z: 0 },
  { id: 'brno', name: 'Brno', theme: 'brno', x: 54, z: 6 },
  { id: 'leto', name: 'Léto', theme: 'summer', x: 100, z: -6 },
  { id: 'byt', name: 'Dveře', theme: 'haunted', x: 146, z: 5 },
  { id: 'auto', name: 'Picasso', theme: 'autumn', x: 192, z: -7 },
  { id: 'vanoce', name: 'Vánoce', theme: 'christmas', x: 238, z: 2 },
];
