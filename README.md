<p align="center"><img src="brand/icon.svg" width="128" alt="Siros icon: a sealed storage pit with one grain in it"></p>

<h1 align="center">Siros</h1>

<p align="center">Plays the original files from your <a href="https://siloserver.org/">Silo</a> server on an LG webOS TV, and passes DTS, TrueHD and Dolby Vision through as they are.</p>

A *siros* (σιρός) was a pit the ancient Greeks dug to store grain. The Roman writer Varro said wheat kept for fifty years in one, as long as no air got in. "Silo" is traditionally traced back to the same word, though [that is disputed](https://www.etymonline.com/word/silo). Siros treats your films the same way: what comes out is what you put in.

Siros is a fork of [Hopper](https://github.com/wjbeckett/hopper-webos), a Silo app for LG TVs. Hopper did the hard part: browsing, phone pairing, profiles, Watch Party and the player itself all come from there. Siros changes how films are requested and how the app looks. It is an independent project, not made or endorsed by Hopper, Silo or LG.

## What's different from Hopper, and why

Hopper is made for every LG TV from webOS 6 on, so it asks only for what the TV's browser says it can play. Siros has a narrower aim, and two reasons for changing things:

1. **Play the file you own.** On a rooted TV with a good receiver, the TV can play far more than its browser admits. Siros lets you say so.
2. **Feel like Silo's own TV apps.** If you also use Silo on Android TV or Apple TV, the buttons, menus, lettering and spacing should be where you expect them. Hopper follows those apps in features and has its own look. Siros follows them more closely in looks too, mostly using the sizes in Silo's Android TV app.

### Playback

| Change | Why |
| --- | --- |
| **Direct Play**: Auto, Preferred or Only | Silo can decide to convert a film because of a speed reading or a quality limit. Preferred and Only always ask for the original first. |
| **4K is never transcoded** on Preferred | Transcoding 4K is heavy work for the server and loses quality. If the 4K file can't play, Siros moves to the film's 1080p file at the same position. |
| **Force Audio Passthrough**: Off, Auto, DTS, or DTS + TrueHD | The browser says no to DTS and TrueHD even on a TV that plays them, so Silo converts the sound. Auto sends TrueHD only when the receiver says it takes it. |
| **Force Profile 7 Passthrough** | Most UHD Blu-ray remuxes use Dolby Vision Profile 7. Silo rewrites those for a TV app unless the app says it can handle them. |
| **Falls back to the main server** | If one of Silo's delivery nodes can't be reached, the TV reports the same error as for a file it can't play. Siros asks the main server for the same file before giving up on the original. |

The three settings (Direct Play and the two Force ones) are under **Settings → Playback → Advanced**. They are saved on that TV only and start on Auto or Off, so a new install asks Silo for films the way Hopper does until you change them.

### The player

| Change | Why |
| --- | --- |
| Audio, Subtitles and Playback always show their names, and menus open at the bottom right | As in Silo's TV apps. Hopper showed icons until you moved to them, and opened a wide card across the top. |
| OK with the controls hidden only shows them | As on Android TV. In Hopper it paused the film. |
| Subtitles read "Arabic" and "SRT" | Instead of codes such as "AR" and "SUBRIP". |
| A **Stats** button | Hopper and Silo's TV apps keep Stats inside the Playback menu. This one has its own button and stays over the film while you watch. It shows the file's exact formats, whether Silo is converting anything, how much is buffered and how often the film has stalled, so you can check that you're getting the original. |

### Browsing

| Change | Why |
| --- | --- |
| Android TV's lettering: Inter throughout, with its weights and letter spacing | So the two apps look like one family. |
| Android TV's spacing on Home, library, Search and title pages: more room between pictures, and rows that run off the screen's edges | It is easier to look at from a sofa, and shows that a row carries on. |
| A smaller top bar, set lower | Same reason. |
| Title logos on Home | Hopper leaves them out on TVs to keep scrolling quick. Siros loads one only after you've stopped on a title. |
| Larger profile pictures on Who's watching | The same size as in Silo's Android TV app. They were less than half as wide. |
| Labels on posters follow the size, weight and border you chose in Silo | They were too large and could overlap. |
| Movies and Series skip empty libraries, and a library without a recommendations page opens its titles | These showed an error, or the previous library's rows. |

Some differences from Silo's apps are deliberate, some of them Hopper's and some ours. [`docs/DECISIONS.md`](docs/DECISIONS.md) lists them with the reasons.

General fixes belong in Hopper too. The delivery node fix has been [offered there](https://github.com/wjbeckett/hopper-webos/pull/485).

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

A webOS app is a web page, and it normally asks the browser which formats play. On webOS 6 the browser's `canPlayType` returns nothing for DTS and TrueHD, even when the TV's player handles both. Hopper believes the browser, which is right for most TVs, so Silo converts the sound. Three settings change that:

| Setting | What it tells Silo |
| --- | --- |
| **Force Audio Passthrough** (Off, Auto, DTS, DTS + TrueHD) | Adds `dts` and `truehd` to the formats this TV plays directly. The HLS list stays as it was. Auto adds `truehd` only while the TV is on eARC and Pass Through with an amplifier that lists TrueHD; otherwise Silo converts the sound. |
| **Force Profile 7 Passthrough** (needs Dolby Vision on) | Silo sends a Profile 7 file as it is only to a client that says it converts the video itself. Siros claims `client_dv7_to_dv81` and `client_dv7_to_hdr10`, because the TV does that step (see 4). |
| **Direct Play** (Auto, Preferred, Only) | **Only** offers Silo no HLS or other converted delivery. It asks for original quality, and leaves out the speed estimate, the learned limit and Maximum Bitrate, because each can make Silo convert. If Silo still answers with a converted stream, Siros refuses it and shows an error. **Preferred** asks in the same way, and lets Silo convert only when the original can't play. **Auto** leaves the choice to Silo. |

### 3. LG's own player opens the file

Siros gives the file's address to a plain `<video>` element. On webOS that isn't decoded by the browser: the TV hands it to its built-in media player, which is built on GStreamer and uses the TV's hardware decoders. The app never touches the video or audio data. This is also why the work belongs in the TV and not in the app: whatever LG's player learns to play, every app that direct plays gets.

### 4. DTS Enabler fills the gaps in LG's player

LG's player lacks DTS and TrueHD on many models, and plays Profile 7 files as HDR10. [DTS Enabler](https://github.com/josippapez/dts_restore_plus) adds GStreamer plugins to a **rooted** TV that fix both:

- DTS and TrueHD are recognised, and can go out over eARC without being decoded. The receiver decodes them, so DTS-HD MA and Atmos arrive whole.
- Profile 7 is turned into Profile 8.1 as it plays, so the screen gets Dolby Vision. The file on the server isn't changed.
- Some of those discs carry a full second video layer (FEL). DTS Enabler has an experimental switch that keeps it on the C1 and G1 with firmware 03.53.45.
- LG's player decrypts HTTPS slowly in software, which can make very large films stall when they come from an `https` address. DTS Enabler 2.116.0 has an experimental switch for that, "Smoother films over HTTPS", on the C1, G1 and A1 with the same firmware.

### 5. The receiver decodes the sound

The TV's Digital Sound Out has to be on Pass Through with eARC on. ARC and optical can carry DTS, but not DTS-HD MA or TrueHD.

## What you need

- An LG TV with webOS 6 or later, and a Silo server.
- For DTS, TrueHD and Dolby Vision from Profile 7: a rooted TV with DTS Enabler, with its passthrough options turned on.
- For DTS-HD MA and TrueHD: a receiver or soundbar that decodes them, connected over eARC.

On a TV without root, Direct Play still works for files the TV already plays (H.264 or HEVC in MP4 or MKV, with AAC, Dolby Digital or Dolby Digital Plus). Leave the two Force settings off there: the TV may play the picture with no sound.

## When a file can't play as it is

With **Direct Play** on **Only**, you get an error instead of a converted stream. Expect one for:

- image subtitles (PGS), which Silo burns into the picture
- video or sound this TV can't play directly
- a server that limits the bitrate for your account

On **Preferred**, Siros moves to a converted stream, and says so, when:

- Silo can't send the file as it is
- the TV can't open or decode it, leaves out its sound, or hasn't started a file sent because of a Force setting within 20 seconds
- you pick a lower quality, an image subtitle, or a sound track the TV can't switch to by itself

If the TV had been playing the original for 30 seconds or more, Siros starts the original again once before it gives up on it. A 4K picture is never transcoded on Preferred. Siros takes a 4K stream from Silo only if the picture is copied as it is (the sound may be converted). Otherwise it plays the film's 1080p file from the same position, and says so. If there's no 1080p file, the original stays or you get an error.

Picture-based subtitles (PGS) have to be drawn into the video by Silo, so picking them on a 4K film also moves you to the 1080p file. If that file has text subtitles in the same language, those are used and nothing is transcoded. If it has neither, the 4K original carries on without them.

A slow connection never causes a conversion, and image subtitles are never turned on by themselves. The next title starts with the original again.

On **Auto**, a file the TV refuses starts again over HLS, and your quality limits and connection speed can make Silo convert too.

You may see "proxy" in Silo's stream details. That is one of Silo's own delivery nodes passing the file on, not a conversion. Which node sends it is a server setting (`playback.routing.direct_play_egress`), and a client can't choose it. If the node can't be reached, Siros asks Silo once for the same file from the main server. We have seen that work on a TV.

## What has been tested

On one TV: a rooted LG C1 with webOS 6 (firmware 03.53.45), DTS Enabler 2.112 to 2.115.1 and a receiver fed from eARC, in December 2026.

| Test | Result |
| --- | --- |
| 4K Dolby Vision with TrueHD Atmos | Played as the original file. The receiver showed Dolby Atmos over Dolby TrueHD. |
| The same film with Auto passthrough, when TrueHD isn't reported | Played the original file with its Dolby Digital Plus Atmos track, with no conversion. |
| Profile 7 film with a full second layer (FEL) | Both layers reached the TV's decoder, with no dropped pictures when we checked partway through about five minutes of film. A whole film hasn't been checked. |
| DTS film | Played well by ear. |
| FLAC and AAC films | Both played with sound. The FLAC went out untouched. |
| DTS-HD MA | Reached the receiver as DTS-HD Master Audio from LG's Media Player. Not tried with a film in Siros. |
| Image subtitles on a 4K film | Moved to the 1080p file at the same place, with the subtitles drawn in. Two short stalls, 0.8 seconds in all. |
| Large film (about 80 Mbit/s) over HTTPS | On DTS Enabler 2.115.1, the test version that added the HTTPS switch: 0 of 3 plays of a 75-second scene stalled with it on, and 1 of 2 with it off. |
| Delivery node that can't be reached | The original file carried on from the main server. |

Other TVs, including ones without root, haven't been tested.

## Known limits

- **Image subtitles (PGS)** can't be drawn over the 4K original yet. This is the next thing we want to add.
- **Text subtitles can take a minute or two to appear** on a very large file, because the whole track is loaded first.
- **Styled (ASS) subtitles** lose their styling.
- **Big 4K films can start slowly.** One took about 10 seconds in our tests.
- **Stats says a Profile 7 film's second layer isn't used**, even when DTS Enabler is using it. Siros can't see what the TV does with it.
- **Silence can't be detected.** If a Force setting is on and the TV can't play the sound, you may get a picture without any.
- **Keep other things off the TV while a big film plays.** Watching the TV over SSH was enough to make ours stutter.

## Install

Download the `.ipk` from [Releases](https://github.com/altheus/siros-webos/releases) and install it with [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop) or LG's `ares-install`. The TV has to be in Developer Mode or rooted. These are beta versions, with Siros's own numbers from 0.1.0. Settings shows which Hopper they are based on.

To build it yourself you need Node.js and LG's webOS CLI; [CONTRIBUTING.md](CONTRIBUTING.md) covers the setup.

```bash
git clone https://github.com/altheus/siros-webos.git
cd siros-webos
npm install
WEBOS_DEVICE=livingroom npm run webos:deploy
```

Siros has its own app ID (`io.github.altheus.siros`), so it installs beside Hopper and needs its own sign-in.

## Branches

- `siros` is this app: Hopper 1.5.0 RC 2 plus the changes above.
- `next` is where changes are put together first.
- `main` is Hopper's `main`, unchanged, for pulling in updates.

Several files in `docs/`, and `CLAUDE.md`, are Hopper's and still use its name.

## Credits and licence

- [Hopper](https://github.com/wjbeckett/hopper-webos) by wjbeckett and contributors: the app itself.
- [DTS Enabler](https://github.com/josippapez/dts_restore_plus) by josippapez: DTS, TrueHD and Dolby Vision Profile 7 in LG's player.
- [Silo](https://siloserver.org/): the server. "Silo" is a trademark of Silo Media L.L.C., used here only to say what Siros works with.

Siros is a modified version of Hopper, changed in December 2026. Like Hopper it is under the [GNU Affero General Public License v3.0 or later](LICENSE), including the Siros icon. The Hopper name and artwork belong to its maintainer and are not used as this app's identity. The bundled Inter fonts are under the SIL Open Font License (`public/fonts/OFL.txt`).

Please report problems [here](https://github.com/altheus/siros-webos/issues), not to Hopper, unless they also happen in an official Hopper build.
