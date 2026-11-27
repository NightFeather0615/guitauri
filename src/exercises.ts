/** A built-in exercise, written in alphaTex. */
export interface Exercise {
  id: string;
  name: string;
  tex: string;
}

// Notes are written fret.string, with string 1 the high E.
const EM = "(0.1 0.2 0.3 2.4 2.5 0.6)";
const G = "(3.1 0.2 0.3 0.4 2.5 3.6)";
const C = "(0.1 1.2 0.3 2.4 3.5)";
const D = "(2.1 3.2 2.3 0.4)";
const AM = "(0.1 1.2 2.3 2.4 0.5)";
const E = "(0.1 0.2 1.3 2.4 2.5 0.6)";
const A = "(0.1 2.2 2.3 2.4 0.5)";
const DM = "(1.1 3.2 2.3 0.4)";

export const EXERCISES: Exercise[] = [
  {
    id: "open-strings",
    name: "空弦（單音，由低到高再回來）",
    tex: `\\title "空弦"
\\tempo 60
:2 0.6 0.5 | 0.4 0.3 | 0.2 0.1 | 0.1 0.2 | 0.3 0.4 | 0.5 0.6`,
  },
  {
    id: "c-major-scale",
    name: "C 大調音階（第一把位）",
    tex: `\\title "C 大調音階"
\\tempo 60
:4 3.5 0.4 2.4 3.4 | 0.3 2.3 0.2 1.2 | 1.2 0.2 2.3 0.3 | 3.4 2.4 0.4 3.5`,
  },
  {
    id: "low-chromatic",
    name: "低音弦半音階（測試低頻的半音分辨）",
    tex: `\\title "低音弦半音階"
\\tempo 60
:4 0.6 1.6 2.6 3.6 | 4.6 0.5 1.5 2.5 | 3.5 4.5 0.4 1.4`,
  },
  {
    id: "repeated-notes",
    name: "同音連彈（測試起音偵測）",
    tex: `\\title "同音連彈"
\\tempo 60
:4 0.3 0.3 0.3 0.3 | 0.6 0.6 0.6 0.6 | 1.2 1.2 1.2 1.2`,
  },
  {
    id: "legato",
    name: "搥弦與勾弦（沒有撥弦的音）",
    tex: `\\title "搥弦與勾弦"
\\tempo 60
:4 0.3 {h} 2.3 2.3 {h} 0.3 | 5.2 {h} 7.2 7.2 {h} 5.2 | 0.4 {h} 2.4 2.4 {h} 0.4`,
  },
  {
    id: "open-chords",
    name: "開放和弦（Em G C D Am E A Dm）",
    tex: `\\title "開放和弦"
\\tempo 60
:1 ${EM} | ${G} | ${C} | ${D} | ${AM} | ${E} | ${A} | ${DM}`,
  },
  {
    id: "chord-changes",
    name: "和弦轉換（含同和弦重複刷）",
    tex: `\\title "和弦轉換"
\\tempo 60
:2 ${G} ${G} | ${C} ${C} | ${D} ${D} | ${G} ${EM} | ${AM} ${D} | ${G} ${G}`,
  },
  {
    id: "similar-chords",
    name: "只差一指的和弦（E/Em、A/Am、D/Dm）",
    tex: `\\title "只差一指的和弦"
\\tempo 60
:2 ${E} ${EM} | ${E} ${EM} | ${A} ${AM} | ${A} ${AM} | ${D} ${DM} | ${D} ${DM}`,
  },
];
