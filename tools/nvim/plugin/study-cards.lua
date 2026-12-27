-- :Cards [trainer] [card] opens a card, :w saves it to GitHub, :CardsPreview shows it in the browser.
if vim.g.loaded_study_cards then return end
vim.g.loaded_study_cards = true

local root = vim.fn.fnamemodify(debug.getinfo(1, 'S').source:sub(2), ':p:h:h')
local script = vim.fn.fnamemodify(root, ':h') .. '/cards.py'
vim.opt.runtimepath:append(root) -- for syntax/studycard.vim when this file is loaded with :source
local subjects = { 'matan', 'diffeq', 'mots', 'electrical', 'java', 'scilab', 'glossary' }
local cache = (vim.env.XDG_CACHE_HOME or vim.fn.expand('~/.cache')) .. '/study-cards'
local server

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
local function draft(buf)
  if not server then return end
  local lines = vim.api.nvim_buf_get_lines(buf, 0, -1, false)
  table.insert(lines, 1, vim.api.nvim_buf_get_name(buf))
  vim.fn.writefile(lines, cache .. '/preview.tmp')
  vim.uv.fs_rename(cache .. '/preview.tmp', cache .. '/preview.txt')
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

local function open(subject, key)
  run({ 'open', subject, key }, function(path)
    vim.cmd('noswapfile edit ' .. vim.fn.fnameescape(path)) -- GitHub guards against two editors
    local buf = vim.api.nvim_get_current_buf()
    vim.bo[buf].filetype = 'markdown'
    pcall(vim.treesitter.stop, buf)
    vim.bo[buf].syntax = 'studycard'
    vim.wo.wrap, vim.wo.linebreak = true, true
    local group = vim.api.nvim_create_augroup('study_card_' .. buf, { clear = true })
    vim.api.nvim_create_autocmd('BufWritePost', { group = group, buffer = buf, callback = function() save(buf) end })
    vim.api.nvim_create_autocmd({ 'TextChanged', 'TextChangedI', 'BufEnter' },
      { group = group, buffer = buf, callback = function() draft(buf) end })
    if vim.g.study_cards_part then -- the part chosen in the browser
      vim.fn.cursor(1, 1)
      if vim.fn.search('^<!-- часть ' .. vim.g.study_cards_part .. ':', 'cW') > 0 then vim.cmd('normal! jzt') end
      vim.g.study_cards_part = nil
    end
    draft(buf)
  end)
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

vim.api.nvim_create_user_command('CardsPreview', function()
  local url = 'http://127.0.0.1:8765/'
  if server then return vim.ui.open(url) end
  vim.fn.mkdir(cache, 'p')
  server = vim.system(command('preview'), {
    text = true,
    stdout = vim.schedule_wrap(function(_, data)
      if data and data:find(url, 1, true) then vim.ui.open(url) end
    end),
  }, vim.schedule_wrap(function(r)
    server = nil
    if r.code ~= 0 and r.stderr and r.stderr ~= '' then say(r.stderr, vim.log.levels.ERROR) end
  end))
  if vim.api.nvim_buf_get_name(0):find('study-cards', 1, true) then draft(0) end
end, {})

vim.api.nvim_create_autocmd('VimLeavePre', { callback = function() if server then server:kill('sigterm') end end })
