# Release / Distribucija (Betting Shop)

Ovaj dokument opisuje kako napraviti instalacione pakete i šta se šalje krajnjem korisniku.

## Šta se šalje korisniku

Ne šalje se source kod niti ceo projekat, već gotov instalacioni fajl iz `dist-electron/`.

- **Linux**:
  - Preporučeno: `dist-electron/betting-shop_<ver>_amd64.deb`
  - Alternativa (portable): `dist-electron/Betting Shop-<ver>.AppImage`
- **Windows**:
  - NSIS installer: `dist-electron/*Setup*.exe` (generiše se na Windows-u)
- **macOS**:
  - DMG: `dist-electron/*.dmg` (generiše se na macOS-u)

## Šta je `dist-electron/`

`dist-electron/` je output folder od `electron-builder`:

- gotovi instaleri/paketi (.deb, .AppImage, .exe, .dmg)
- pomoćni “unpacked” folderi (npr. `linux-unpacked/`) za debug/proveru

**Ne komituje se u git** (već je ignorisan u `.gitignore`).

## Pre build-a (sve platforme)

1. Proveri verziju aplikacije (root `package.json` → `version`) i po potrebi je podigni.
2. Instaliraj dependencies:
   - `npm install`
3. (Opcionalno) pokreni dev:
   - `npm run start`

> Napomena: build radi `ng build` + generiše ikonice + pakuje Electron.

## Build komande

### Linux (na Linux mašini)

- Build (paketi):
  - `npm run build:linux`

Očekuj u `dist-electron/`:

- `Betting Shop-<ver>.AppImage`
- `betting-shop_<ver>_amd64.deb`

### Windows (na Windows mašini)

- Build (installer):
  - `npm run build:win`

Očekuj u `dist-electron/`:

- `*Setup*.exe` (NSIS)

> Napomena: moguće je cross-build sa Linux-a uz Wine, ali preporuka je da se Windows build radi na Windows-u.

### macOS (na Mac mašini)

- Build (DMG):
  - `npm run build:mac`

Očekuj u `dist-electron/`:

- `*.dmg`

> Napomena: macOS build praktično mora na macOS-u (zbog Apple toolchain/signing).

## Brza provera paketa (smoke test)

### Linux

- Test `.deb` (preporučeno):
  - `sudo dpkg -i dist-electron/betting-shop_*_amd64.deb || sudo apt -f install -y`
  - Pokreni iz menija (Show Applications) ili: `gtk-launch betting-shop`

- Test `.AppImage`:
  - `chmod +x "dist-electron/Betting Shop-*.AppImage"`
  - `./"dist-electron/Betting Shop-*.AppImage"`

Proveri:

- da se aplikacija otvara
- da ikonica postoji u meniju (posebno kad je instalirano preko `.deb`)

### Windows

- Pokreni `*Setup*.exe` → install
- Proveri da li se pojavila u Start meniju i da li ikonica izgleda ok

### macOS

- Otvori `.dmg` → prevuci app u `Applications`
- Pokreni iz Launchpad-a
- Ako je blokirana: System Settings → Privacy & Security → “Open Anyway”

## Ikonice

Ikonice se generišu iz `electron/assets/icon.png`:

- `npm run icons:generate`

Generiše:

- `electron/assets/icon.ico` (Windows)
- `electron/assets/icon.icns` (macOS)

## Napomena o potpisivanju (production)

- **Windows**: preporučeno code-signing (sertifikat), da ne iskače SmartScreen.
- **macOS**: za širu distribuciju treba signing + notarization.

Ovo nije obavezno za lokalnu instalaciju/test, ali jeste za “glatku” instalaciju kod krajnjih korisnika.
