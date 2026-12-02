(function () {
  "use strict";

  globalThis.createGLIntermission = function (screen, onSortie) {
    const get = id => document.getElementById(id);
    const sortie = get("sortie");
    const title = get("prep-title");
    const details = get("prep-details");
    const commands = [...screen.querySelectorAll("[data-prep]")];
    let units = [];
    let selected = "briefing";

    const descriptions = {
      maintenance: {
        title: "ABF整備",
        rows: () => units.map(unit =>
          `${unit.name} / ${unit.frame}　HP ${unit.hp}/${unit.maxHp}`)
      },
      supplies: {
        title: "補給",
        rows: () => units.map(unit => unit.maxShield
          ? `${unit.name}　シールド ${unit.shield}/${unit.maxShield}`
          : `${unit.name}　弾薬 ${unit.ammo}回分`)
      },
      pilots: {
        title: "操縦士",
        rows: () => units.map(unit =>
          `${unit.name}　移動 ${unit.mobility} / 索敵 ${unit.sensor}`)
      },
      briefing: {
        title: "ブリーフィング",
        text: "武装略奪団に襲われたエリーを護衛し、敵ABFを全機撃破せよ。ローズイーグルは攻撃できないため、グラントで退路を確保する。"
      }
    };

    function renderDetails() {
      const page = descriptions[selected];
      title.textContent = page.title;
      for (const command of commands) {
        command.setAttribute("aria-pressed", String(command.dataset.prep === selected));
      }
      if (page.rows) {
        const list = document.createElement("ul");
        for (const row of page.rows()) {
          const entry = document.createElement("li");
          entry.textContent = row;
          list.append(entry);
        }
        details.replaceChildren(list);
      } else {
        const paragraph = document.createElement("p");
        paragraph.textContent = page.text;
        details.replaceChildren(paragraph);
      }
    }

    for (const command of commands) {
      command.addEventListener("click", () => {
        selected = command.dataset.prep;
        renderDetails();
      });
    }
    sortie.addEventListener("click", onSortie);

    function refresh(game, deployed) {
      units = GLTactics.allyIds.map(id => game.units[id]);
      const status = game.result === "won" ? "護衛成功" : game.result ? "任務失敗" :
        deployed ? "作戦中" : "次の契約";
      get("contract-status").textContent = `${status} / MISSION 01`;
      sortie.querySelector("span").textContent = game.result ? "再出撃" : deployed ? "作戦に戻る" : "出撃";
      get("hangar-frames").textContent = `${units.filter(unit => unit.hp > 0).length} / ${units.length} 機`;
      get("hangar-ammo").textContent = `${units.reduce((total, unit) => total + (unit.hp > 0 ? unit.ammo : 0), 0)} 回分`;
      get("hangar-shield").textContent = `${game.units.E.shield} / ${game.units.E.maxShield}`;
      renderDetails();
    }

    return { refresh };
  };
}());
