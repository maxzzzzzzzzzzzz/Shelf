# Code signing the Windows installer

Windows (SmartScreen) flags unsigned installers downloaded from the internet.
That flag is not a bug you can code away - it is Windows saying "this file has
no verified publisher". Two things remove it, one costs money and one doesn't.

## Option A - for your friend today (free)

SmartScreen only triggers on files with the Mark of the Web (i.e. files
downloaded from the internet or email). Before running the installer, your
friend can:

1. Right-click `Shelf Setup x.y.z.exe` -> **Properties**
2. Tick **Unblock** at the bottom of the General tab -> **OK**
3. Run the installer. Windows will still ask once ("Windows protected your PC")
   only if they skip step 2 - then choose **More info -> Run anyway**.

Sending over USB, or a LAN share, avoids the flag entirely.

## Option B - sign it for real (requires a certificate)

Since June 2023, Microsoft requires OV/EV code-signing keys to live in an HSM
or hardware token, so you cannot simply generate a cert and be trusted.

| Route | Approx. cost | Notes |
| --- | --- | --- |
| **Azure Trusted Signing** | ~$10/month | Cheapest legit route. Microsoft-hosted signing; needs identity verification (individuals supported in some countries), a few days to approve. |
| OV certificate (e.g. SSL.com, Sectigo, Certum) | ~$200-400/year | Needs identity/business verification and a hardware token or cloud HSM. |
| EV certificate | ~$300-500/year | Instantly gains SmartScreen reputation, but the most expensive and most paperwork. |

Even with a certificate, SmartScreen reputation builds over time for new
publishers - the first downloads may still show a prompt, but it is a
"known publisher" prompt instead of "unrecognized app".

### Wiring a certificate into the build

Once you have credentials, electron-builder signs automatically. For Azure
Trusted Signing, add to the `build.win` section in `package.json`:

```json
"win": {
  "target": ["nsis"],
  "azureSignOptions": {
    "publisherName": "<your verified publisher name>",
    "endpoint": "https://<region>.codesigning.azure.net",
    "codeSigningAccountName": "<account>",
    "certificateProfileName": "<profile>"
  }
}
```

For a traditional certificate use `certificateSubjectName` (or
`certificateFile`/`certificatePassword` with a PFX) instead, see
https://www.electron.build/code-signing.

### Also worth doing once you have one

- Sign the installer AND `Shelf.exe` (electron-builder does both when
  configured).
- Keep `"productName": "Shelf"` in `package.json` matching the publisher name
  you registered.
