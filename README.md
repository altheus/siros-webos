<p align="center"><img src="brand/icon.svg" width="128" alt="Siros icon: a sealed storage pit with one grain in it"></p>

<h1 align="center">Siros</h1>

<p align="center">Plays the original files from your <a href="https://siloserver.org/">Silo</a> server on an LG webOS TV, and passes DTS, TrueHD and Dolby Vision through as they are.</p>

A *siros* (σιρός) was a pit the ancient Greeks dug to store grain. The Roman writer Varro said wheat kept for fifty years in one, as long as no air got in. "Silo" is traditionally traced back to the same word, though [that is disputed](https://www.etymonline.com/word/silo). Siros treats your films the same way: what comes out is what you put in.

Siros is a fork of [Hopper](https://github.com/wjbeckett/hopper-webos) 1.4.0 with three added playback settings. Everything else, from browsing to phone pairing to the player, is Hopper's work. It is an independent project, not made or endorsed by Hopper, Silo or LG.

## How it works

The aim is that nothing on the way from the server to the screen and the receiver converts the picture or sound. That takes four parts, and Siros is only one of them.

```mermaid
flowchart LR
  A["Silo server<br/>sends the file unchanged"] --> B["Siros<br/>asks for the original only"]
  B --> C["LG's own player<br/>opens the file"]
  C --> D["DTS Enabler (rooted TV)<br/>DTS, TrueHD, Profile 7"]
  D --> E["Screen<br/>Dolby Vision"]
  D --> F["eARC<br/>receiver decodes the sound"]
```

### 1. The server sends the file

Silo can deliver a title as the original file over HTTP (`original_http`), or as an HLS stream it makes while you watch. For a webOS client, HLS is where the losses come from: DTS and TrueHD become AAC, and a Dolby Vision Profile 7 file (most UHD Blu-ray remuxes) is rewritten. So Siros has to get `original_http`, and Silo only offers it for formats the client says it can play.

### 2. Siros says what the TV can really play

A webOS app is a web page, and it normally asks the browser which formats play. On webOS 6 the browser's `canPlayType` returns nothing for DTS and TrueHD, even when the TV's player handles both. Hopper believes the browser, which is right for most TVs, so Silo converts the sound. Three settings change that. They are under **Settings → Playback → Advanced**, are saved on that TV only, and are all off until you turn them on.

| Setting | What it tells Silo |
| --- | --- |
| **Force Audio Passthrough** (Off, DTS, DTS + TrueHD) | Adds `dts` and `truehd` to the formats this TV plays directly. The HLS list stays as it was. |
| **Force Profile 7 Passthrough** (needs Dolby Vision on) | Silo sends a Profile 7 file as it is only to a client that says it converts the video itself. Siros claims `client_dv7_to_dv81` and `client_dv7_to_hdr10`, because the TV does that step (see 4). |
| **Direct Play Only** | Offers Silo no HLS or other converted delivery. It asks for original quality, and leaves out the speed estimate, the learned limit and Maximum Bitrate, because each can make Silo convert. If Silo still answers with a converted stream, Siros refuses it and shows an error. |

### 3. LG's own player opens the file

Siros gives the file's address to a plain `<video>` element. On webOS that isn't decoded by the browser: the TV hands it to its built-in media player, which is built on GStreamer and uses the TV's hardware decoders. The app never touches the video or audio data. This is also why the work belongs in the TV and not in the app: whatever LG's player learns to play, every app that direct plays gets.

### 4. DTS Enabler fills the gaps in LG's player

LG's player lacks DTS and TrueHD on many models, and plays Profile 7 files as HDR10. [DTS Enabler](https://github.com/josippapez/dts_restore_plus) adds GStreamer plugins to a **rooted** TV that fix both:

- DTS and TrueHD are recognised, and can go out over eARC without being decoded. The receiver decodes them, so DTS-HD MA and Atmos arrive whole.
- Profile 7 is turned into Profile 8.1 as it plays, so the screen gets Dolby Vision. The file on the server isn't changed. The second video layer of a FEL disc isn't used on webOS 6.

### 5. The receiver decodes the sound

The TV's Digital Sound Out has to be on Pass Through with eARC on. ARC and optical can carry DTS, but not DTS-HD MA or TrueHD.

## What you need

- An LG TV with webOS 6 or later, and a Silo server.
- For DTS, TrueHD and Dolby Vision from Profile 7: a rooted TV with DTS Enabler, with its passthrough options turned on.
- For DTS-HD MA and TrueHD: a receiver or soundbar that decodes them, connected over eARC.

On a TV without root, Direct Play Only still works for files the TV already plays (H.264 or HEVC in MP4 or MKV, with AAC, Dolby Digital or Dolby Digital Plus). Leave the two Force settings off there: the TV may play the picture with no sound.

## When a file can't play as it is

With **Direct Play Only** on, you get an error instead of a converted stream. Expect one for:

- image subtitles (PGS), which Silo burns into the picture
- video or sound this TV can't play directly
- a server that limits the bitrate for your account

With it off, a file the TV refuses starts again over HLS. So does one sent because of a Force setting that hasn't started within 20 seconds.

You may see "proxy" in Silo's stream details. That is one of Silo's own delivery nodes passing the file on, not a conversion. Which node sends it is a server setting (`playback.routing.direct_play_egress`), and a client can't choose it. If the node can't be reached, Siros asks Silo once for the same file from the main server. That retry has unit tests but hasn't been seen working on a TV yet.

## What has been tested

On a rooted LG C1 with webOS 6 and DTS Enabler 2.112.2, December 2026.

| Test | Result |
| --- | --- |
| TrueHD Atmos in a Profile 7 film | The receiver showed Dolby Atmos over Dolby TrueHD, and the TV reported 4K Dolby Vision. |
| DTS film | Played well by ear. The receiver's display wasn't checked. |
| DTS-HD MA | Reached the receiver as DTS-HD Master Audio from a test web page and LG's Media Player. Not tried in this app. |
| Direct Play Only | Unit tests only. Not tried on a TV yet. |
| The Siros name, icon and app ID | Builds and passes the tests. Not installed on a TV yet. |

The film tests used Hopper 1.4.0 with the two Force settings added, before the rename.

**Not settled yet:** a 65 Mbit/s film kept pausing to buffer in our tests. At least some of those pauses came from our own monitoring: with nothing connected to the TV it started smoothly, and the pauses began when the monitor did. The TV's processor has little to spare at that bitrate, so avoid running anything else on it.

## Install

There are no ready-made packages yet. You need Node.js and LG's webOS CLI; [CONTRIBUTING.md](CONTRIBUTING.md) covers the setup.

```bash
git clone https://github.com/altheus/siros-webos.git
cd siros-webos
npm install
WEBOS_DEVICE=livingroom npm run webos:deploy
```

Siros has its own app ID (`io.github.altheus.siros`), so it installs beside Hopper and needs its own sign-in.

## Branches

- `siros` is this app: Hopper 1.4.0 plus the changes above.
- `main` is Hopper's `main`, unchanged, for pulling in updates.

Several files in `docs/`, and `CLAUDE.md`, are Hopper's and still use its name.

## Credits and licence

- [Hopper](https://github.com/wjbeckett/hopper-webos) by wjbeckett and contributors: the app itself.
- [DTS Enabler](https://github.com/josippapez/dts_restore_plus) by josippapez: DTS, TrueHD and Dolby Vision Profile 7 in LG's player.
- [Silo](https://siloserver.org/): the server. "Silo" is a trademark of Silo Media L.L.C., used here only to say what Siros works with.

Siros is a modified version of Hopper, changed in December 2026. Like Hopper it is under the [GNU Affero General Public License v3.0 or later](LICENSE), including the Siros icon. The Hopper name and artwork belong to its maintainer and are not used as this app's identity. The bundled Inter fonts are under the SIL Open Font License (`public/fonts/OFL.txt`).

Please report problems [here](https://github.com/altheus/siros-webos/issues), not to Hopper, unless they also happen in an official Hopper build.
