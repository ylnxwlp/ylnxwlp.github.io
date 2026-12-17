/**
 * 湖畔：浏览器端的入口。
 *
 *   stage    湖、风、花瓣、镜头，一直在场
 *   passage  翻页
 *   hero     首页：开场、诗句、观测台、纸船
 *   reading  文章页：关窗、章节链接、目录的枝条
 *   page     每页都要重新布置的：导航、问候、浮现、花签
 *   notes    第二种解释
 *   ui       昼夜、风、声、快捷键、点击
 *   glide    鼠标滚轮的惯性
 *   comments 留言簿（giscus）
 *   ready    正文在了没有、整页在了没有
 *
 * 文案与开关在 source/_data/lakeside.yml，接线在 scripts/lakeside.js。
 */
import { stage } from "./lakeside/stage.js";
import { whenBody } from "./lakeside/ready.js";
import { bindKeys, bindTouches, buildDock, followClock, resumeSound, rollCake } from "./lakeside/ui.js";
import { hero, isArriving, lost, lowerCurtain, markArrived } from "./lakeside/hero.js";
import { confirmCopies, isShut, reading, toggleWindow } from "./lakeside/reading.js";
import { dress, reveal } from "./lakeside/page.js";
import { passage } from "./lakeside/passage.js";
import { nextNote } from "./lakeside/notes.js";
import { sound } from "./lakeside/sound.js";
import { glide } from "./lakeside/glide.js";
import { comments } from "./lakeside/comments.js";

let visit = null;

function leavePage() {
  visit?.abort();
  visit = null;
}

function enterPage() {
  visit?.abort();
  visit = new AbortController();
  const { signal } = visit;
  dress(signal);
  hero(signal);
  lost(signal);
  reading(signal);
  comments();
}

// 这个脚本取到就运行，页面可能还没解析完：湖面先在后台准备，正文在了再布置这一页
const ready = stage.start({ after: whenBody, curtain: isArriving });
stage.onFrame(() => sound.update());
passage({
  leaving: () => toggleWindow(false, true),
  before: leavePage,
  after: enterPage,
  settled: () => visit && reveal(visit.signal),
});
bindKeys({ toggleWindow, isShut });
bindTouches();
confirmCopies();
buildDock();
rollCake();
glide();
followClock();
resumeSound();
whenBody.then(() => {
  markArrived();
  enterPage();
  reveal(visit.signal);
});
ready.then(() => isArriving() && lowerCurtain());

const note = nextNote();
if (note) {
  console.log(
    `%c${note.term}%c\n${note.text}`,
    "font: 600 20px 'Shippori Mincho', serif; color: #d9669c; line-height: 2",
    "font: 14px serif; color: inherit; line-height: 1.8",
  );
}
