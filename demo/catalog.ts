import type { MovieInfo } from "../src/types.ts";

export type DemoMarkerSeed = {
  position: number;
  by: string;
  label: string;
};

export type DemoFilm = {
  info: MovieInfo;
  ext: string;
  mediaPath: string;
  posters: [string, string, string];
  subtitlesVtt: Record<string, string>;
  markers: DemoMarkerSeed[];
};

const NOCTURNE_EN_VTT = `WEBVTT

00:00:01.200 --> 00:00:05.800
Platform nine stays empty after midnight.

00:00:06.500 --> 00:00:11.800
Only the sodium lamps keep counting the seconds.

00:00:14.800 --> 00:00:20.400
The last express always arrives three frames late.

00:00:21.500 --> 00:00:27.200
If you miss the green signal, you wait until morning.

00:00:29.000 --> 00:00:35.000
Signal cleared. Doors closing along the corridor.

00:00:36.200 --> 00:00:40.800
Nocturne at Station 9 — Reel 01.
`;

const NOCTURNE_FR_VTT = `WEBVTT

00:00:01.200 --> 00:00:05.800
Le quai numéro neuf reste vide après minuit.

00:00:06.500 --> 00:00:11.800
Seules les lampes au sodium comptent encore les secondes.

00:00:14.800 --> 00:00:20.400
Le dernier express arrive toujours trois images en retard.

00:00:21.500 --> 00:00:27.200
Si tu rates le feu vert, tu attends jusqu'au matin.

00:00:29.000 --> 00:00:35.000
Voie libre. Fermeture des portes le long du couloir.

00:00:36.200 --> 00:00:40.800
Nocturne at Station 9 — Bobine 01.
`;

const SOLEIL_FR_VTT = `WEBVTT

00:00:01.000 --> 00:00:05.500
Le phare balaye la baie toutes les quatre secondes.

00:00:06.200 --> 00:00:11.000
À cette heure-ci, l'horizon garde encore la couleur du cuivre.

00:00:13.000 --> 00:00:18.200
La marée haute efface les repères sur la digue.

00:00:19.000 --> 00:00:23.500
On entend les cloches du port bien avant de voir les voiles.

00:00:25.200 --> 00:00:30.500
Avant l'aube, toute la côte bascule dans le bleu.

00:00:31.500 --> 00:00:35.000
Soleil de Minuit — Bobine 02.
`;

const SOLEIL_EN_VTT = `WEBVTT

00:00:01.000 --> 00:00:05.500
The lighthouse sweeps the bay every four seconds.

00:00:06.200 --> 00:00:11.000
At this hour, the horizon still holds the colour of copper.

00:00:13.000 --> 00:00:18.200
High tide erases every mark along the seawall.

00:00:19.000 --> 00:00:23.500
You hear the harbour bells long before the sails appear.

00:00:25.200 --> 00:00:30.500
Before dawn, the whole coastline turns to slate blue.

00:00:31.500 --> 00:00:35.000
Soleil de Minuit — Reel 02.
`;

const KINETOSCOPE_EN_VTT = `WEBVTT

00:00:01.000 --> 00:00:05.500
Aperture open. Twenty-four frames per second.

00:00:06.200 --> 00:00:09.600
Every shutter blade divides light into stillness.

00:00:11.000 --> 00:00:15.800
Motion is only memory stitched across dark intervals.

00:00:16.500 --> 00:00:19.600
Step one frame back to see the seam.

00:00:21.200 --> 00:00:26.000
Final reel. End of study four.
`;

const KINETOSCOPE_FR_VTT = `WEBVTT

00:00:01.000 --> 00:00:05.500
Ouverture complète. Vingt-quatre images par seconde.

00:00:06.200 --> 00:00:09.600
Chaque pale d'obturateur découpe la lumière en silence.

00:00:11.000 --> 00:00:15.800
Le mouvement n'est qu'un souvenir cousu entre deux noirs.

00:00:16.500 --> 00:00:19.600
Recule d'une image pour voir la couture.

00:00:21.200 --> 00:00:26.000
Dernière bobine. Fin de l'étude numéro quatre.
`;

export const DEMO_FILMS: readonly DemoFilm[] = [
  {
    info: {
      id: "nocturne-station-9",
      title: "Nocturne at Station 9",
      year: 2024,
      rel: "Nocturne at Station 9 (2024)/Nocturne.at.Station.9.2024.mp4",
      size: 1_480_000_000,
      duration: 42,
      bitrate: 1850,
      container: "mov,mp4,m4a,3gp,3g2,mj2",
      video: {
        index: 0,
        codec: "h264",
        profile: "Main",
        pixFmt: "yuv420p",
        width: 960,
        height: 540,
        fps: 24,
        bitDepth: 8,
        hdr: false,
        colorTransfer: "bt709",
        tag: "avc1",
        copyable: true,
      },
      audio: [
        {
          index: 1,
          codec: "aac",
          lang: "eng",
          channels: 2,
          title: "Original Stereo",
          default: true,
          webPlayable: true,
        },
      ],
      subtitles: [
        { key: "e2", kind: "embedded", codec: "webvtt", lang: "eng", title: "English", forced: false, text: true },
        { key: "e3", kind: "embedded", codec: "webvtt", lang: "fre", title: "Français", forced: false, text: true },
      ],
      direct: true,
    },
    ext: "mp4",
    mediaPath: "/media/nocturne-station-9.mp4",
    posters: [
      "/media/nocturne-station-9-poster.jpg",
      "/media/nocturne-station-9-p2.jpg",
      "/media/nocturne-station-9-p3.jpg",
    ],
    subtitlesVtt: { e2: NOCTURNE_EN_VTT, e3: NOCTURNE_FR_VTT },
    markers: [
      { position: 6.0, by: "Camille", label: "Platform lamps" },
      { position: 15.5, by: "Sacha", label: "Act II title cut" },
      { position: 29.0, by: "Camille", label: "Signal cleared" },
    ],
  },
  {
    info: {
      id: "soleil-de-minuit",
      title: "Soleil de Minuit",
      year: 2025,
      rel: "Soleil de Minuit (2025)/Soleil.de.Minuit.2025.mp4",
      size: 1_240_000_000,
      duration: 36,
      bitrate: 1720,
      container: "mov,mp4,m4a,3gp,3g2,mj2",
      video: {
        index: 0,
        codec: "h264",
        profile: "Main",
        pixFmt: "yuv420p",
        width: 960,
        height: 540,
        fps: 24,
        bitDepth: 8,
        hdr: false,
        colorTransfer: "bt709",
        tag: "avc1",
        copyable: true,
      },
      audio: [
        {
          index: 1,
          codec: "aac",
          lang: "fre",
          channels: 2,
          title: "Version originale",
          default: true,
          webPlayable: true,
        },
      ],
      subtitles: [
        { key: "e2", kind: "embedded", codec: "webvtt", lang: "fre", title: "Français", forced: false, text: true },
        { key: "e3", kind: "embedded", codec: "webvtt", lang: "eng", title: "English", forced: false, text: true },
      ],
      direct: true,
    },
    ext: "mp4",
    mediaPath: "/media/soleil-de-minuit.mp4",
    posters: [
      "/media/soleil-de-minuit-poster.jpg",
      "/media/soleil-de-minuit-p2.jpg",
      "/media/soleil-de-minuit-p3.jpg",
    ],
    subtitlesVtt: { e2: SOLEIL_FR_VTT, e3: SOLEIL_EN_VTT },
    markers: [
      { position: 5.0, by: "Sacha", label: "Copper horizon" },
      { position: 13.5, by: "Camille", label: "High tide" },
      { position: 25.5, by: "Noé", label: "Blue hour shift" },
    ],
  },
  {
    info: {
      id: "kinetoscope-study-4",
      title: "Kinetoscope Study No. 4",
      year: 2023,
      rel: "Kinetoscope Study No. 4 (2023)/Kinetoscope.Study.04.2023.mp4",
      size: 960_000_000,
      duration: 30,
      bitrate: 1580,
      container: "mov,mp4,m4a,3gp,3g2,mj2",
      video: {
        index: 0,
        codec: "h264",
        profile: "Main",
        pixFmt: "yuv420p",
        width: 960,
        height: 540,
        fps: 24,
        bitDepth: 8,
        hdr: false,
        colorTransfer: "bt709",
        tag: "avc1",
        copyable: true,
      },
      audio: [
        {
          index: 1,
          codec: "aac",
          lang: "jpn",
          channels: 2,
          title: "Original Mono Mix",
          default: true,
          webPlayable: true,
        },
      ],
      subtitles: [
        { key: "e2", kind: "embedded", codec: "webvtt", lang: "eng", title: "English", forced: false, text: true },
        { key: "e3", kind: "embedded", codec: "webvtt", lang: "fre", title: "Français", forced: false, text: true },
      ],
      direct: true,
    },
    ext: "mp4",
    mediaPath: "/media/kinetoscope-study-4.mp4",
    posters: [
      "/media/kinetoscope-study-4-poster.jpg",
      "/media/kinetoscope-study-4-p2.jpg",
      "/media/kinetoscope-study-4-p3.jpg",
    ],
    subtitlesVtt: { e2: KINETOSCOPE_EN_VTT, e3: KINETOSCOPE_FR_VTT },
    markers: [
      { position: 11.0, by: "Camille", label: "Shutter cadence" },
      { position: 21.5, by: "Sacha", label: "Final reel" },
    ],
  },
];

export const FILM_BY_ID = new Map<string, DemoFilm>(DEMO_FILMS.map((f) => [f.info.id, f]));

export function posterForTime(film: DemoFilm, startSeconds: number): string {
  const dur = film.info.duration || 1;
  const ratio = startSeconds / dur;
  if (ratio < 1 / 3) return film.posters[0];
  if (ratio < 2 / 3) return film.posters[1];
  return film.posters[2];
}
