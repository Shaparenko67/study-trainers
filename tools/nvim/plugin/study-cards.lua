-- :Cards [trainer] [card] opens a card, :w saves it to GitHub, :CardsPreview shows it in the browser.
if _G.StudyCards then return end
_G.StudyCards = {}

local root = vim.fn.fnamemodify(debug.getinfo(1, 'S').source:sub(2), ':p:h:h')
local script = vim.fn.fnamemodify(root, ':h') .. '/cards.py'
vim.opt.runtimepath:append(root) -- for syntax/studycard.vim when this file is loaded with :source
local subjects = { 'matan', 'diffeq', 'mots', 'electrical', 'java', 'scilab', 'glossary' }
local cache = (vim.env.XDG_CACHE_HOME or vim.fn.expand('~/.cache')) .. '/study-cards'
local previewing = false

local function command(...)
  return { vim.g.study_cards_python or 'python3', script, ... }
end

local function say(text, level)
  vim.notify(vim.trim(text), level or vim.log.levels.INFO, { title = 'Study Trainers' })
end

local function run(args, done)
  vim.system(command(unpack(args)), { text = true }, vim.schedule_wrap(function(r)
    if r.code ~= 0 then return say(r.stderr ~= '' and r.stderr or r.stdout, vim.log.levels.ERROR) end
    if r.stderr ~= '' then say(r.stderr, vim.log.levels.WARN) end
    done(vim.trim(r.stdout))
  end))
end

-- What the preview page shows: the text on the screen, saved or not.
local waiting = false
local function draft(buf)
  if not previewing or waiting then return end
  waiting = true
  vim.defer_fn(function()
    waiting = false
    if vim.api.nvim_get_current_buf() ~= buf then return end
    local lines = vim.api.nvim_buf_get_lines(buf, 0, -1, false)
    local at = vim.api.nvim_win_get_cursor(0)
    table.insert(lines, 1, vim.json.encode({
      path = vim.api.nvim_buf_get_name(buf),
      server = vim.v.servername,
      line = at[1],
      col = at[2],
      height = (vim.fn.winline() - 1) / math.max(1, vim.api.nvim_win_get_height(0)),
    }))
    vim.fn.writefile(lines, cache .. '/preview.tmp')
    vim.uv.fs_rename(cache .. '/preview.tmp', cache .. '/preview.txt')
  end, 50)
end

local function save(buf)
  if vim.b[buf].study_saving then
    vim.b[buf].study_again = true
    return
  end
  vim.b[buf].study_saving = true
  vim.system(command('save', vim.api.nvim_buf_get_name(buf)), { text = true }, vim.schedule_wrap(function(r)
    say(r.code == 0 and r.stdout or 'Не сохранено на GitHub. ' .. r.stderr,
      r.code == 0 and vim.log.levels.INFO or vim.log.levels.ERROR)
    if not vim.api.nvim_buf_is_valid(buf) then return end
    vim.b[buf].study_saving = false
    if vim.b[buf].study_again then
      vim.b[buf].study_again = false
      save(buf)
    end
  end))
end

local function go_to(part)
  if not part then return end
  vim.fn.cursor(1, 1)
  if vim.fn.search('^<!-- часть ' .. part .. ':', 'cW') > 0 then vim.cmd('normal! jzt') end
end

-- With kitty's remote control on, bring this window forward after a click in the browser.
local function raise()
  local id = vim.env.KITTY_WINDOW_ID
  if vim.env.KITTY_LISTEN_ON and id then
    pcall(vim.system, { 'kitten', '@', 'focus-window', '--match', 'id:' .. id })
  end
end

-- part is set by the browser button: the card then gets its own tab and leaves the open windows alone.
local function open(subject, key, part)
  local name = subject .. ' ' .. key
  for _, buf in ipairs(vim.api.nvim_list_bufs()) do
    if vim.b[buf].study_card == name and vim.bo[buf].modified then
      vim.cmd('tab sbuffer ' .. buf)
      go_to(part)
      return say('В карточке есть несохранённые правки. Сохраните их: :w', vim.log.levels.WARN)
    end
  end
  run({ 'open', subject, key }, function(path)
    local buf0 = vim.api.nvim_get_current_buf()
    local unnamed = vim.api.nvim_buf_get_name(buf0) == '' and not vim.bo[buf0].modified
    -- Neovim may show a generated startup dashboard in its first tab. Reuse it,
    -- but do not assume arbitrary nofile/scratch buffers are safe to replace.
    local dashboard = vim.bo[buf0].buftype == 'nofile' and vim.bo[buf0].filetype == 'snacks_dashboard'
      and not vim.bo[buf0].buflisted
    local empty = vim.bo[buf0].buftype == '' and vim.api.nvim_buf_line_count(buf0) == 1
      and vim.api.nvim_buf_get_lines(buf0, 0, 1, false)[1] == ''
    local fresh = unnamed and (dashboard or empty)
    -- No swap file: GitHub guards against two editors.
    vim.cmd('noswapfile ' .. (part and not fresh and 'tab drop ' or 'edit ') .. vim.fn.fnameescape(path))
    vim.cmd('silent! checktime')
    local buf = vim.api.nvim_get_current_buf()
    vim.b[buf].study_card = name
    -- Not markdown: a Markdown formatter on save breaks formulas (\, becomes a comma).
    vim.b[buf].autoformat, vim.b[buf].disable_autoformat = false, true
    vim.bo[buf].filetype = 'studycard'
    vim.wo.wrap, vim.wo.linebreak = true, true
    local group = vim.api.nvim_create_augroup('study_card_' .. buf, { clear = true })
    vim.api.nvim_create_autocmd('BufWritePost', { group = group, buffer = buf, callback = function() save(buf) end })
    vim.api.nvim_create_autocmd({ 'TextChanged', 'TextChangedI', 'BufEnter', 'CursorMoved', 'CursorMovedI' },
      { group = group, buffer = buf, callback = function() draft(buf) end })
    vim.api.nvim_create_autocmd('WinScrolled', { group = group, callback = function()
      if vim.api.nvim_get_current_buf() == buf then draft(buf) end
    end })
    go_to(part)
    draft(buf)
    if part then
      vim.fn.writefile({ vim.v.servername }, cache .. '/server')
      say(':w — сохранить на GitHub, :CardsPreview — предпросмотр')
    end
  end)
end

-- Called by tools/cards.py for the button on the site.
function StudyCards.open(subject, key, part)
  if #vim.api.nvim_list_uis() == 0 and vim.v.vim_did_enter == 1 then return 'no window' end
  vim.schedule(function()
    vim.cmd.stopinsert()
    open(subject, key, part)
    raise()
  end)
  return 'ok'
end

-- A click in the preview.
function StudyCards.go(path, line, col)
  vim.schedule(function()
    for _, buf in ipairs(vim.api.nvim_list_bufs()) do
      if vim.api.nvim_buf_get_name(buf) == path then
        local win = vim.fn.win_findbuf(buf)[1]
        if win then vim.api.nvim_set_current_win(win) else vim.cmd('tab sbuffer ' .. buf) end
        pcall(vim.api.nvim_win_set_cursor, 0, { line, col })
        raise()
        return
      end
    end
  end)
  return 'ok'
end

local function pick(subject)
  run({ 'list', subject }, function(out)
    vim.ui.select(vim.split(out, '\n'), {
      prompt = subject,
      format_item = function(line) return (line:gsub('\t', '  ', 1)) end,
    }, function(line)
      if line then open(subject, line:match('^[^\t]+')) end
    end)
  end)
end

vim.api.nvim_create_user_command('Cards', function(o)
  local subject, key = o.args:match('^(%S+)%s*(.-)%s*$')
  if key and key ~= '' then return open(subject, key) end
  if subject then return pick(subject) end
  vim.ui.select(subjects, { prompt = 'Тренажёр' }, function(choice)
    if choice then pick(choice) end
  end)
end, {
  nargs = '*',
  complete = function(lead, line)
    if line:match('^%s*Cards%s+%S+%s') then return {} end
    return vim.tbl_filter(function(s) return vim.startswith(s, lead) end, subjects)
  end,
})

-- A window of its own, so a tiling window manager puts it beside the terminal.
-- Another browser: vim.g.study_cards_browser = { 'firefox', '--new-window' }
local function show(url)
  local cmd = vim.deepcopy(vim.g.study_cards_browser)
  if not cmd then
    for _, name in ipairs({ 'helium-browser', 'helium', 'chromium', 'google-chrome-stable', 'brave' }) do
      if vim.fn.executable(name) == 1 then
        cmd = { name, '--new-window' }
        break
      end
    end
  end
  if not cmd then return say('Не найден браузер для отдельного окна предпросмотра.', vim.log.levels.ERROR) end
  local ok, err = pcall(vim.system, command('preview-window', url, unpack(cmd)), { detach = true, text = true }, vim.schedule_wrap(function(r)
    if r.code ~= 0 then say(r.stderr ~= '' and r.stderr or 'Не удалось открыть браузер предпросмотра: ' .. cmd[1], vim.log.levels.ERROR) end
  end))
  if not ok then say('Не удалось открыть браузер предпросмотра: ' .. tostring(err), vim.log.levels.ERROR) end
end

-- One preview serves every Neovim. It stops by itself some time after its page is closed.
vim.api.nvim_create_user_command('CardsPreview', function()
  local buf = vim.api.nvim_get_current_buf()
  vim.fn.mkdir(cache, 'p')
  vim.system(command('preview'), {
    text = true,
    detach = true,
    stdout = vim.schedule_wrap(function(_, data)
      local url = data and data:match('http://127%.0%.0%.1:%d+/')
      if not url then return end
      previewing = true
      if vim.api.nvim_buf_is_valid(buf) and vim.b[buf].study_card then draft(buf) end
      show(url)
    end),
  }, vim.schedule_wrap(function(r)
    if r.code ~= 0 and r.stderr and r.stderr ~= '' then say(r.stderr, vim.log.levels.ERROR) end
  end))
end, {})
