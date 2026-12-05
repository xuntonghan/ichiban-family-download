(function (root) {
  "use strict";

  const scenes = {
    "kirino-study": ["我的妹妹哪有这么可爱！", "桐乃在窗边翻着书", "50% 40%", "https://www.b-ch.com/titles/2809/007", "第一季第七话"],
    "haruhi-1": ["凉宫春日的忧郁", "春日笑着朝前伸手", "50% 35%", "https://www.b-ch.com/titles/6566/001", "第一话"],
    "haruhi-2": ["凉宫春日的忧郁", "阿虚和春日在活动室布置七夕竹枝", "55% 35%", "https://www.b-ch.com/titles/6566/008", "第八话"],
    "haruhi-3": ["凉宫春日的忧郁", "春日面对同伴笑着开口", "52% 38%", "https://www.b-ch.com/titles/6566/027", "第二十七话"],
    "eupho-1": ["吹响吧！上低音号", "久美子抱着金色的上低音号", "56% 34%", "https://www.b-ch.com/titles/4540/003", "第三话"],
    "eupho-2": ["吹响吧！上低音号", "吹奏乐部的三位同伴在练习室交谈", "52% 35%", "https://www.b-ch.com/titles/4540/010", "第十话"],
    "eupho-3": ["吹响吧！上低音号", "久美子手持上低音号和学姐对着乐谱排练", "56% 40%", "https://www.b-ch.com/titles/4540/012", "第十二话"],
    "keion-1": ["轻音少女", "小唯在舞台上对着麦克风唱歌", "47% 40%", "https://www.b-ch.com/titles/2166/012", "第十二话"],
    "keion-2": ["轻音少女", "轻音部四人一起走过街道", "50% 35%", "https://www.b-ch.com/titles/2166/002", "第二话"],
    "keion-3": ["轻音少女", "小唯认真看向前方，三位同伴从身后围观", "72% 42%", "https://www.b-ch.com/titles/2166/005", "第五话"],
    "bocchi-1": ["孤独摇滚！", "一里背着琴包回过头", "49% 30%", "https://www.b-ch.com/titles/7876/006", "第六话"],
    "bocchi-2": ["孤独摇滚！", "喜多站在舞台的麦克风前", "48% 37%", "https://www.b-ch.com/titles/7876/005", "第五话"],
    "bocchi-3": ["孤独摇滚！", "虹夏、一里和喜多一起停在街边", "50% 40%", "https://www.b-ch.com/titles/7876/012", "第十二话"]
  };

  function paint(img, key) {
    if (img.dataset.scene === key) return;
    const [series, description, position] = scenes[key];
    img.dataset.scene = key;
    img.src = "art/" + key + ".jpg";
    img.alt = "《" + series + "》动画剧照，" + description;
    img.style.setProperty("--scene-position", position);
  }

  function picture(key, className, lazy = true) {
    const img = document.createElement("img");
    img.className = className;
    img.decoding = "async";
    img.loading = lazy ? "lazy" : "eager";
    paint(img, key);
    return img;
  }

  function credits() {
    const wrap = document.createElement("div");
    wrap.className = "scene-credits";
    const portrait = document.createElement("section");
    const label = document.createElement("h3");
    label.textContent = "《路人女主的养成方法 Fine》";
    const character = document.createElement(root.LampAndroid ? "span" : "a");
    character.textContent = "加藤惠头像 · 剧场版官方人物介绍";
    if (!root.LampAndroid) {
      character.href = "https://saenai-movie.com/character/megumi_kato/";
      character.target = "_blank";
      character.rel = "noopener noreferrer";
      character.referrerPolicy = "no-referrer";
    }
    portrait.append(label, character);
    wrap.append(portrait);
    const groups = new Map();
    for (const [series, , , href, episode] of Object.values(scenes)) {
      if (!groups.has(series)) {
        const group = document.createElement("section");
        const title = document.createElement("h3");
        title.textContent = "《" + series + "》";
        group.append(title);
        wrap.append(group);
        groups.set(series, group);
      }
      const link = document.createElement(root.LampAndroid ? "span" : "a");
      link.textContent = "万代频道 · " + episode;
      if (!root.LampAndroid) {
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.referrerPolicy = "no-referrer";
      }
      groups.get(series).append(link);
    }
    const movie = document.createElement(root.LampAndroid ? "span" : "a");
    movie.textContent = "动画官网 · 专注画面原片段";
    if (!root.LampAndroid) {
      movie.href = "https://bocchi.rocks/omnibus/special/x69gif/";
      movie.target = "_blank";
      movie.rel = "noopener noreferrer";
      movie.referrerPolicy = "no-referrer";
    }
    groups.get("孤独摇滚！").append(movie);
    return wrap;
  }

  root.HomeworkScenes = {paint, picture, credits};
})(globalThis);
