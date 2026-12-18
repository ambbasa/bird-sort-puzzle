// Lightweight i18n for global YouTube Playables builds.
// Default language is Korean ('ko') on standard web/GitHub Pages so existing UX is unchanged.
// In YouTube Playables, ytgame.system.getLanguage() selects 'ko' or English ('en') fallback.
var SP = window.SP = window.SP || {};
(function () {
  var lang = (SP.platform && typeof SP.platform.getLanguage === 'function') ? SP.platform.getLanguage() : 'ko';
  var EN_MAP = {
    '버드 팝! 둥지 정리': 'Bird Pop! Nest Sort',
    '불러오는 중…': 'Loading…',
    '세로 화면으로 돌려 주세요': 'Please rotate to portrait',
    '스테이지': 'Stages',
    '설정': 'Settings',
    '접근성': 'Accessibility',
    '심볼 크게': 'Large Symbols',
    '움직임 줄이기': 'Reduce Motion',
    '남은 새 수 보기': 'Show Remaining Count',
    '사운드': 'Audio',
    '효과음': 'Sound Effects',
    '진동': 'Haptics',
    '비행': 'Flight',
    '빠른 비행': 'Fast Flight',
    '화면': 'Display',
    '라이트/다크 전환': 'Toggle Light/Dark',
    '닫기': 'Close',
    '게임 종료': 'Exit Game',
    '되돌리기': 'Undo',
    '재시작': 'Restart',
    '횃대 추가': 'Add Perch',
    '클리어!': 'Clear!',
    '스테이지 클리어!': 'Stage Clear!',
    '오늘의 도전 완료!': 'Daily Challenge Clear!',
    '다음': 'Next',
    '캠페인으로': 'Campaign',
    '모든 스테이지 클리어!': 'All Stages Cleared!',
    '오늘의 도전': 'Daily Challenge',
    '새 테마 해금!': 'New Theme Unlocked!',
    '계속하기': 'Continue',
    '처음부터 다시 할까요?': 'Restart this stage?',
    '지금까지의 이동이 사라져요.': 'Your current moves will be reset.',
    '다시하기': 'Restart',
    '취소': 'Cancel',
    '게임을 종료할까요?': 'Exit the game?',
    '진행 상황은 저장돼요.': 'Your progress is saved.',
    '종료하기': 'Exit'
  };

  function setText(el, ko) {
    if (!el) return;
    var val = EN_MAP[ko];
    if (val) el.textContent = val;
  }

  function applyStaticEN() {
    document.documentElement.lang = 'en';
    document.title = 'Bird Pop! Nest Sort';

    var splashTitle = document.querySelector('#splash .splash-title');
    if (splashTitle) splashTitle.textContent = 'Bird Pop! Nest Sort';
    var splashLoad = document.querySelector('#splash .splash-load');
    if (splashLoad) splashLoad.textContent = 'Loading…';
    var rot = document.getElementById('rotate');
    if (rot) rot.textContent = 'Please rotate to portrait';

    var ariaMap = {
      settings: 'Open Settings',
      stagesBtn: 'Open Stages',
      hint: 'Hint'
    };
    Object.keys(ariaMap).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.setAttribute('aria-label', ariaMap[id]);
    });

    var stagesBtn = document.getElementById('stagesBtn');
    if (stagesBtn) {
      var icon = stagesBtn.querySelector('i');
      stagesBtn.textContent = '';
      if (icon) stagesBtn.appendChild(icon);
      stagesBtn.appendChild(document.createTextNode('Stages'));
    }

    [['undo', 'Undo'], ['restart', 'Restart'], ['add', 'Add Perch']].forEach(function (pair) {
      var btn = document.getElementById(pair[0]);
      if (!btn) return;
      var spans = btn.querySelectorAll('span');
      for (var i = 0; i < spans.length; i++) {
        var sp = spans[i];
        if (!sp.classList.contains('cnt') && !sp.classList.contains('v5-ico-add-perch')) {
          sp.textContent = pair[1];
          break;
        }
      }
    });

    document.querySelectorAll('.ov .title, .ov button, #setsect .sect, #setsect .toggle > span, #menu .title, #endov .sub, #restartov .sub, #exitov .sub').forEach(function (el) {
      var t = (el.textContent || '').trim();
      if (EN_MAP[t]) {
        // Preserve nested <small> inside toggle labels if present
        var small = el.querySelector('small');
        if (small) {
          el.firstChild.nodeValue = EN_MAP[t];
        } else {
          el.textContent = EN_MAP[t];
        }
      }
    });

    var rmNote = document.getElementById('rmnote');
    if (rmNote) rmNote.textContent = ' On via device setting';
    var endSub = document.querySelector('#endov .sub');
    if (endSub) endSub.innerHTML = 'Amazing job! New stages are coming soon.<br>In the meantime, try the Daily Challenge.';
  }

  function apply() {
    lang = (SP.platform && typeof SP.platform.getLanguage === 'function') ? SP.platform.getLanguage() : 'ko';
    // Clean static ad tag immediately when running without ads (Playables / web 'none')
    if (SP.platform && SP.platform.isYT) {
      document.querySelectorAll('.adtag-cnt').forEach(function (el) { el.textContent = ''; });
    }
    if (lang === 'en') applyStaticEN();
  }

  SP.i18n = {
    lang: function () { return lang; },
    isEN: function () { return lang === 'en'; },
    t: function (ko) { return (lang === 'en' && EN_MAP[ko]) ? EN_MAP[ko] : ko; },
    apply: apply
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
  else apply();
})();
