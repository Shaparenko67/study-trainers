# Вход через GitHub и правка карточек из Neovim

## Вход через GitHub

Google и GitHub ведут в один аккаунт Supabase, поэтому прогресс общий. Настройка нужна один раз, её делает владелец проекта Supabase.

1. В GitHub откройте **Settings → Developer settings → OAuth Apps → New OAuth App**. Homepage URL: `https://shafed.github.io/study-trainers/`. Authorization callback URL: `https://cdrlnohkndbhzfhkwikz.supabase.co/auth/v1/callback`.
2. В Supabase откройте **Authentication → Sign In / Providers → GitHub**, вставьте Client ID и Client Secret и включите вход. Кнопка появится на странице аккаунта сама.
3. Там же включите **Allow manual linking**.
4. В **Authentication → URL Configuration → Redirect URLs** добавьте `https://shafed.github.io/study-trainers/session/account/?google_callback=1`. Существующий callback стабильной версии оставьте.
5. Откройте [аккаунт учебной сессии](https://shafed.github.io/study-trainers/session/account/), войдите **через Google** в прежний аккаунт и нажмите «Привязать GitHub».

Важно не входить через GitHub до пятого шага. Если почта в GitHub и Google разная, Supabase создаст второй, пустой аккаунт, и привязать этот GitHub к прежнему уже не получится, пока второй аккаунт не удалён в Supabase.

После входа через GitHub учебная сессия автоматически начинает вход в редактор. При первой выдаче отдельного разрешения GitHub App может запросить согласие; право записи по-прежнему проверяет GitHub, редактор работает только у `shafed`. В той же вкладке действующий доступ используется повторно без входа (до выхода, закрытия вкладки или истечения срока доступа). Если вошли через Google, в редакторе остаётся обычная кнопка входа. На странице аккаунта учебной сессии проверенному владельцу доступна ссылка «Редактор карточек» в той же вкладке.

## Правка из Neovim

Нужны Neovim 0.10 или новее, Python 3.9 или новее и [GitHub CLI](https://cli.github.com/) после `gh auth login`. Другие плагины не нужны.

### Кнопка на сайте

В редакторе кнопка «Открыть в Neovim» открывает выбранную часть карточки новой вкладкой в уже запущенном Neovim: в том, где карточки открывались в прошлый раз, иначе в запущенном последним. Если Neovim не запущен, откроется новое окно терминала. Когда вы вернётесь в браузер, редактор покажет сохранённый текст. Подготовка нужна один раз, пока только для Linux:

```sh
git clone https://github.com/shafed/study-trainers ~/study-trainers
python3 ~/study-trainers/tools/cards.py install
```

Терминал определяется сам. Другой можно указать так: `cards.py install kitty`. Если папку репозитория перенесли, повторите `install`. Если карточка открылась не там, причина записана в `~/.cache/study-cards/open.log`. Удалить кнопку из системы: `rm ~/.local/share/applications/study-cards.desktop`.

Neovim откроет карточку, но его окно само вперёд не выйдет. В kitty это исправляет настройка в `kitty.conf` (после неё перезапустите kitty):

```conf
allow_remote_control socket-only
listen_on unix:@kitty
```

### Без кнопки

Карточку открывает и команда в терминале, `init.lua` менять не нужно:

```sh
nvim -c "source ~/study-trainers/tools/nvim/plugin/study-cards.lua" -c "Cards diffeq К1"
```

Чтобы команды были в Neovim всегда, подключите папку `tools/nvim`. Для lazy.nvim:

```lua
{ dir = "~/study-trainers/tools/nvim" }
```

Без менеджера плагинов, в `init.lua`:

```lua
vim.opt.runtimepath:append("~/study-trainers/tools/nvim")
```

Команды:

- `:Cards` — выбрать тренажёр и карточку; `:Cards diffeq К1` — открыть сразу.
- `:w` — проверить карточку и записать её в `main`. Через минуту-две правка появится в учебной сессии.
- `:CardsPreview` — открыть в браузере предпросмотр. Он показывает текст и формулы сразу, пока вы печатаете, ещё до сохранения. Предпросмотр прокручивается вместе с Neovim и выделяет фразу под курсором, а нажатие на фразу или формулу ставит курсор на неё в Neovim. Он открывается отдельным окном Helium, Chromium, Chrome или Brave; другой браузер: `vim.g.study_cards_browser = { "firefox", "--new-window" }`. Место окна выбирает оконный менеджер: тайловый поставит его рядом с терминалом.

Карточка открывается одним файлом. Строки `<!-- часть 2: Доказательство -->` отделяют её части, а теги показаны без длинных атрибутов: при записи они вернутся на место. Если тег, знак `$` или метка сноски потерялись, запись остановится и напишет, что исправить. Если ту же часть успели изменить на GitHub, чужая правка не затирается. Текст в любом случае остаётся в `~/.cache/study-cards`.

VimTeX собирает документы `.tex`, а карточка — это текст с формулами и HTML, поэтому для неё сделан свой предпросмотр. Тип файла — `studycard`, а не `markdown`: автоформатеры Markdown портят формулы при сохранении.

Если Python запускается другой командой, укажите её: `vim.g.study_cards_python = "python"`.

Без Neovim то же делают `python3 tools/cards.py list diffeq`, `open diffeq К1` и `save ФАЙЛ`.

Разбор карточек написан дважды: `shared/cards.js` для сайта и `tools/cards.py` для Neovim. Меняйте их вместе.
