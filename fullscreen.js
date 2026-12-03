(function () {
  "use strict";

  const root = document.documentElement;
  const buttons = [...document.querySelectorAll("[data-fullscreen-toggle]")];
  const dialog = document.getElementById("fullscreen-dialog");
  const message = document.getElementById("fullscreen-message");
  const optionStatus = document.getElementById("fullscreen-option-status");
  const touch = window.matchMedia("(any-pointer: coarse)");
  const standalone = window.matchMedia("(display-mode: standalone), (display-mode: fullscreen)");
  const iphone = /iPhone|iPod/.test(navigator.userAgent);
  const installMessage = "Safariの共有メニューから「ホーム画面に追加」を選び、「Webアプリとして開く」が表示される場合はオンにしてください。ホーム画面から起動すると、Safariのセーブ・設定・認証は引き継がれません。続きはSafariで同じURLを開くと再開できます。";
  let changing = false;

  function canToggle() {
    return document.fullscreenEnabled && typeof root.requestFullscreen === "function" &&
      typeof document.exitFullscreen === "function";
  }

  function syncButtons() {
    const active = document.fullscreenElement === root;
    // Browsers can report fullscreen display mode during an API session too.
    const available = touch.matches && (!standalone.matches || active) && !navigator.standalone;
    const offerHelp = available && iphone && !canToggle();
    for (const button of buttons) {
      button.hidden = !(available && (canToggle() || offerHelp));
      button.disabled = changing;
      button.textContent = offerHelp ? "全画面の案内" : active ? "全画面を解除" : "全画面";
    }
  }

  async function toggle(event) {
    if (changing || event.currentTarget.hidden) return;
    if (!canToggle()) {
      message.textContent = installMessage;
      if (!dialog.open) dialog.showModal();
      return;
    }

    const button = event.currentTarget;
    const options = button.closest("dialog");
    const reopenOptions = options?.open;
    optionStatus.hidden = true;
    changing = true;
    syncButtons();
    // Reopen OPTION above the root element after it enters the top layer.
    if (reopenOptions) options.close();
    try {
      if (document.fullscreenElement === root) await document.exitFullscreen();
      else await root.requestFullscreen();
    } catch {
      const error = "全画面表示を切り替えられませんでした。";
      if (reopenOptions) {
        optionStatus.textContent = error;
        optionStatus.hidden = false;
      } else {
        message.textContent = error;
        dialog.showModal();
      }
    } finally {
      changing = false;
      syncButtons();
      if (reopenOptions) {
        options.showModal();
        if (!button.hidden) button.focus({ preventScroll: true });
      }
    }
  }

  for (const button of buttons) button.addEventListener("click", toggle);
  document.addEventListener("fullscreenchange", syncButtons);
  touch.addEventListener("change", syncButtons);
  standalone.addEventListener("change", syncButtons);
  syncButtons();
}());
