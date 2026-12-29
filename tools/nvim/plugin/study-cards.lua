-- :Cards [trainer] [card] opens a card, :w saves it to GitHub, :CardsPreview shows it in the browser.
if _G.StudyCards and _G.StudyCards.version == 5 then return end
_G.StudyCards = { version = 5 }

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
  if vim.fn.search('^<!%-%- часть ' .. part .. ':', 'cW') > 0 then vim.cmd('normal! jzt') end
end

-- With kitty's remote control on, bring this window forward after a click in the browser.
local function raise()
  local id = vim.env.KITTY_WINDOW_ID
  if vim.env.KITTY_LISTEN_ON and id then
    pcall(vim.system, { 'kitten', '@', 'focus-window', '--match', 'id:' .. id })
  end
end

-- A browser click can arrive while a picker is still open. Close only this
-- plugin's menu before changing buffers; otherwise :edit can target the input window.
local picker, selection_id, prompt = nil, 0, nil
local function match_chunks(label, words)
  local spans = {}
  for _, word in ipairs(words) do
    local pattern = '\\c\\V' .. vim.fn.escape(word, '\\')
    local from = 0
    while from < #label do
      local m = vim.fn.matchstrpos(label, pattern, from)
      local a, b = m[2], m[3]
      if a < 0 or b <= a then break end
      spans[#spans + 1] = { a, b }
      from = b
    end
  end
  table.sort(spans, function(a, b) return a[1] < b[1] end)
  local merged = {}
  for _, span in ipairs(spans) do
    local last = merged[#merged]
    if last and span[1] <= last[2] then last[2] = math.max(last[2], span[2])
    else merged[#merged + 1] = span end
  end
  local chunks, offset = {}, 0
  for _, span in ipairs(merged) do
    if span[1] > offset then chunks[#chunks + 1] = { label:sub(offset + 1, span[1]) } end
    chunks[#chunks + 1] = { label:sub(span[1] + 1, span[2]), 'SnacksPickerMatch' }
    offset = span[2]
  end
  if offset < #label then chunks[#chunks + 1] = { label:sub(offset + 1) } end
  return chunks
end

local function choose(items, opts, callback)
  selection_id = selection_id + 1
  local id = selection_id
  prompt = opts.prompt
  -- Snacks' Lua string:lower() only case-folds ASCII. Use Neovim's
  -- Unicode-aware tolower for Russian section and footnote names too.
  opts.snacks = {
    live = true,
    matcher = { ignorecase = true, smartcase = false },
    finder = function(_, ctx)
      local query = vim.fn.tolower(vim.trim(ctx.filter.search or ''))
      local words = vim.split(query, '%s+', { trimempty = true })
      local found = {}
      for index, item in ipairs(items) do
        local label = (opts.format_item or tostring)(item)
        local text = index .. ' ' .. label
        local lower = vim.fn.tolower(text)
        if vim.iter(words):all(function(word) return lower:find(word, 1, true) ~= nil end) then
          local entry = type(item) == 'table' and setmetatable({}, { __index = item }) or {}
          entry.text, entry.item, entry.idx = text, item, index
          entry.label, entry.words = label, words
          -- We render our Unicode-aware spans below, not Snacks' case-sensitive live regex.
          entry.positions = {}
          found[#found + 1] = entry
        end
      end
      return found
    end,
    format = function(entry, active)
      local index = tostring(entry.idx)
      local padding = string.rep(' ', math.max(0, #tostring(active:count()) - #index))
      local chunks = { { padding .. index .. '.', 'SnacksPickerIdx' }, { ' ' } }
      vim.list_extend(chunks, match_chunks(entry.label, entry.words))
      return chunks
    end,
  }
  picker = vim.ui.select(items, opts, function(item)
    if selection_id ~= id then return end
    picker, prompt = nil, nil
    callback(item)
  end)
end

local function dismiss_menu()
  selection_id = selection_id + 1
  local old, old_prompt = picker, prompt
  picker, prompt = nil, nil
  if type(old) == 'table' and type(old.close) == 'function' then
    pcall(function() old:close() end)
  end
  -- Supports a select menu opened by an earlier version of this plugin.
  if vim.bo.filetype == 'snacks_picker_input' and _G.Snacks and Snacks.picker then
    local ok, active = pcall(Snacks.picker.get, { source = 'select' })
    if ok then
      for _, menu in ipairs(active) do
        local title = menu.opts.title or ''
        local trainer = vim.iter(subjects):any(function(subject)
          return title == subject or vim.startswith(title, subject .. ' · ')
        end)
        if title == old_prompt or title == 'Тренажёр' or title == 'Раздел карточки' or trainer then
          menu:close()
        end
      end
    end
  end
end

-- Navigation never edits the buffer: the numeric markers still round-trip to GitHub.
local nav_ns = vim.api.nvim_create_namespace('study_cards_navigation')
local function plain(value)
  return vim.trim((value:gsub('<[^>]+>', ''):gsub('%s+', ' ')))
end

local function navigation(buf)
  local lines = vim.api.nvim_buf_get_lines(buf, 0, -1, false)
  local sections, notes, in_bank = {}, {}, false
  for i, line in ipairs(lines) do
    local label = line:match('^<!%-%- часть %d+: (.*) %-%->$')
    if label then
      in_bank = label == 'Сноски'
      local first = i + 1
      while first <= #lines and lines[first] == '' do first = first + 1 end
      if first > #lines or lines[first]:match('^<!%-%- часть ') then first = i end
      local number, field = label:match('^Сноски · (%d+) · (.+)$')
      local entry = { label = label, line = first, col = 0, note = number, field = field }
      sections[#sections + 1] = entry
      if number and field == 'Название' then
        notes[number] = { title = plain(lines[first]), line = first, col = 0 }
      end
    elseif in_bank then
      -- Differential equations keep the note bank as HTML. Include each real heading in the outline.
      local at = 1
      while true do
        local a, b, title = line:find('<h4>(.-)</h4>', at)
        if not a then break end
        sections[#sections + 1] = { label = 'Сноска — ' .. plain(title), line = i, col = a - 1 }
        at = b + 1
      end
    end
  end
  for _, section in ipairs(sections) do
    local note = notes[section.note]
    if note then
      section.label = 'Сноска ' .. section.note .. ' — ' .. note.title .. ' · ' .. section.field
    end
  end
  return sections, notes, lines
end

local function jump(section)
  -- A normal G motion records the place in the jump list, so Ctrl-O returns to it.
  vim.cmd('normal! ' .. section.line .. 'G')
  vim.api.nvim_win_set_cursor(0, { section.line, section.col or 0 })
  vim.cmd('normal! zz')
end

local function outline(buf)
  local sections = navigation(buf)
  if #sections == 0 then return say('Разделы карточки не найдены.', vim.log.levels.WARN) end
  if vim.api.nvim_get_current_buf() ~= buf then return end
  -- Same window-local location list as Neovim's built-in gO. Entries
  -- reference the existing buffer, including the byte column of HTML notes.
  local items = vim.tbl_map(function(section)
    return {
      bufnr = buf, lnum = section.line, col = (section.col or 0) + 1,
      text = section.label,
    }
  end, sections)
  vim.fn.setloclist(0, {}, ' ', { title = 'Оглавление карточки', items = items })
  vim.cmd.lopen(math.min(#items, 12))
  vim.w.qf_toc = vim.api.nvim_buf_get_name(buf)
  vim.bo.filetype = 'qf'
  -- Like the card itself, search section and note names without case sensitivity.
  vim.keymap.set('n', '/', '/\\c', { buffer = true, desc = 'Поиск в оглавлении без регистра' })
  vim.keymap.set('n', '?', '?\\c', { buffer = true, desc = 'Обратный поиск в оглавлении без регистра' })
end

local function annotate(buf)
  if not vim.api.nvim_buf_is_valid(buf) then return end
  local _, notes, lines = navigation(buf)
  vim.api.nvim_buf_clear_namespace(buf, nav_ns, 0, -1)
  for i, line in ipairs(lines) do
    local offset = 1
    while true do
      local a, b, number = line:find('⟦(%d+)⟧', offset)
      if not a then break end
      local note = notes[number]
      if note and note.title ~= '' then
        local title = note.title
        if vim.fn.strchars(title) > 48 then title = vim.fn.strcharpart(title, 0, 47) .. '…' end
        vim.api.nvim_buf_set_extmark(buf, nav_ns, i - 1, b, {
          virt_text = { { ' ‹' .. title .. '›', 'Comment' } }, virt_text_pos = 'inline',
          right_gravity = false,
        })
      end
      offset = b + 1
    end
  end
end

local function note_at_cursor(buf)
  local _, notes, lines = navigation(buf)
  local cursor = vim.api.nvim_win_get_cursor(0)
  local line, col = lines[cursor[1]], cursor[2] + 1
  local offset = 1
  while true do
    local a, b, number = line:find('⟦(%d+)⟧', offset)
    if not a then break end
    if a <= col and col <= b and notes[number] then return jump(notes[number]) end
    offset = b + 1
  end
  vim.cmd('normal! gf')
end

local function attach_navigation(buf)
  vim.keymap.set('n', 'gO', function() outline(buf) end, { buffer = buf, desc = 'Разделы карточки' })
  -- Search within a card without case sensitivity; do not change global vim options.
  vim.keymap.set('n', '/', '/\\c', { buffer = buf, desc = 'Поиск в карточке без регистра' })
  vim.keymap.set('n', '?', '?\\c', { buffer = buf, desc = 'Обратный поиск без регистра' })
  vim.keymap.set('n', 'gf', function() note_at_cursor(buf) end, { buffer = buf, desc = 'К сноске под курсором (или открыть файл)' })
  local group = vim.api.nvim_create_augroup('study_card_nav_' .. buf, { clear = true })
  vim.api.nvim_create_autocmd({ 'BufEnter', 'TextChanged', 'InsertLeave' }, {
    buffer = buf, group = group, callback = function() annotate(buf) end,
  })
  annotate(buf)
end

vim.api.nvim_create_user_command('CardsOutline', function() outline(vim.api.nvim_get_current_buf()) end, { force = true })

-- part is set by the browser button: the card then gets its own tab and leaves the open windows alone.
local function open(subject, key, part)
  local name = subject .. ' ' .. key
  for _, buf in ipairs(vim.api.nvim_list_bufs()) do
    if vim.b[buf].study_card == name and vim.bo[buf].modified then
      vim.cmd('tab sbuffer ' .. buf)
      attach_navigation(buf)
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
    attach_navigation(buf)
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
      say('gO — разделы, gf — к сноске, Ctrl-O — назад, :w — сохранить')
    end
  end)
end

-- Called by tools/cards.py for the button on the site.
function StudyCards.open(subject, key, part)
  if #vim.api.nvim_list_uis() == 0 and vim.v.vim_did_enter == 1 then return 'no window' end
  vim.schedule(function()
    dismiss_menu()
    vim.cmd.stopinsert()
    vim.schedule(function()
      open(subject, key, part)
      raise()
    end)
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

local function pick(subject, preferred)
  local requested = selection_id
  run({ 'list', subject }, function(out)
    if selection_id ~= requested then return end
    local list = vim.split(out, '\n', { trimempty = true })
    local function open_selected(line)
      if line then open(subject, line:match('^[^\t]+'), 1) end
    end
    if preferred and preferred ~= '' then
      local title = vim.fn.tolower(plain(preferred))
      local candidates = vim.tbl_filter(function(line)
        local text = vim.fn.tolower(plain(line:match('\t(.*)$') or ''))
        return text ~= '' and (text == title or vim.startswith(text, title) or vim.startswith(title, text))
      end, list)
      if #candidates == 1 then return open_selected(candidates[1]) end
      if #candidates > 1 then list = candidates end
    end
    choose(list, {
      prompt = subject .. (preferred and (' · ' .. preferred) or ''),
      format_item = function(line) return (line:gsub('\t', '  ', 1)) end,
    }, open_selected)
  end)
end

function StudyCards.select(subject, preferred)
  if #vim.api.nvim_list_uis() == 0 and vim.v.vim_did_enter == 1 then return 'no window' end
  vim.schedule(function()
    dismiss_menu()
    vim.cmd.stopinsert()
    vim.schedule(function()
      if subject then pick(subject, preferred)
      else
        choose(subjects, { prompt = 'Тренажёр' }, function(choice)
          if choice then pick(choice) end
        end)
      end
      raise()
    end)
  end)
  return 'ok'
end

vim.api.nvim_create_user_command('Cards', function(o)
  local subject, key = o.args:match('^(%S+)%s*(.-)%s*$')
  if key and key ~= '' then return open(subject, key) end
  if subject then return pick(subject) end
  choose(subjects, { prompt = 'Тренажёр' }, function(choice)
    if choice then pick(choice) end
  end)
end, {
  nargs = '*', force = true,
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
        -- App mode keeps ordinary links from replacing the preview window.
        cmd = { name, '--app=' }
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
end, { force = true })
