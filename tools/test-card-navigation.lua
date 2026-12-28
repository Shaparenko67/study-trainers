-- Run with nvim --headless -u NONE -l tools/test-card-navigation.lua.
-- Stub GitHub I/O; no real card or cache file is changed.
local cache = vim.fn.tempname()
vim.env.XDG_CACHE_HOME = cache
vim.fn.mkdir(cache .. '/study-cards', 'p')
local fixture = vim.fn.tempname()
local lines = {
  '<!-- matan · №1 · test -->', '<!-- часть 1: Название -->', 'Тест',
  '<!-- часть 2: Доказательство -->', 'Первый переход⟦1⟧ и второй⟦2⟧.',
  '<!-- часть 3: Сноски · 1 · Название -->', 'Признак Вейерштрасса',
  '<!-- часть 4: Сноски · 1 · Пояснение -->', 'Пояснение 1',
  '<!-- часть 5: Сноски · 2 · Название -->', 'Формула Ньютона',
  '<!-- часть 6: Сноски · 2 · Пояснение -->', 'Пояснение 2',
}
vim.fn.writefile(lines, fixture)
vim.system = function(args, _, done)
  assert(args[3] == 'open', vim.inspect(args))
  done({code=0,stdout=fixture,stderr=''})
end
dofile('tools/nvim/plugin/study-cards.lua')
vim.cmd('Cards matan №1')
assert(vim.wait(1000, function() return vim.b.study_card ~= nil end))
local buf = vim.api.nvim_get_current_buf()
assert(vim.bo[buf].filetype=='studycard')
local ns = vim.api.nvim_get_namespaces().study_cards_navigation
local marks = vim.api.nvim_buf_get_extmarks(buf, ns, 0, -1, {details=true})
assert(#marks == 2, vim.inspect(marks))
assert(marks[1][4].virt_text[1][1]:find('Признак Вейерштрасса',1,true))
assert(marks[2][4].virt_text[1][1]:find('Формула Ньютона',1,true))
assert(vim.deep_equal(vim.api.nvim_buf_get_lines(buf,0,-1,false),lines))
assert(not vim.bo[buf].modified)
vim.ui.select = function(items, opts, done)
  assert(opts.snacks.matcher.ignorecase and not opts.snacks.matcher.smartcase)
  local function matches(query)
    return opts.snacks.finder({}, {filter={search=query}})
  end
  local lower, upper = matches('формула ньЮтона'), matches('ФОРМУЛА НЬЮТОНА')
  assert(#lower == 2 and #upper == 2, vim.inspect({lower, upper}))
  assert(lower[1].item == upper[1].item)
  local exact = matches('доказ')
  assert(#exact == 1)
  local highlighted = opts.snacks.format(exact[1], {count=function() return 1 end})
  assert(vim.deep_equal(highlighted[3], {'Доказ', 'SnacksPickerMatch'}), vim.inspect(highlighted))
  local upper_match = matches('ФОРМУЛА')
  local upper_spans = opts.snacks.format(upper_match[1], {count=function() return 2 end})
  assert(vim.iter(upper_spans):any(function(c) return c[1] == 'Формула' and c[2] == 'SnacksPickerMatch' end))
  assert(vim.fn.maparg('/', 'n') == '/\\c')
  assert(vim.fn.maparg('?', 'n') == '?\\c')
  for _, i in ipairs(items) do
    if i.label:find('Сноска 2 — Формула Ньютона · Пояснение',1,true) then return done(i) end
  end
  error(vim.inspect(items))
end
vim.api.nvim_win_set_cursor(0,{5,0})
vim.cmd('CardsOutline')
assert(vim.api.nvim_win_get_cursor(0)[1] == 13)
vim.cmd('normal! \15')
assert(vim.api.nvim_win_get_cursor(0)[1] == 5, vim.inspect(vim.api.nvim_win_get_cursor(0)))
local _, col = lines[5]:find('⟦',1,true)
vim.api.nvim_win_set_cursor(0,{5,col-3})
vim.api.nvim_feedkeys('gf','x',false)
assert(vim.api.nvim_win_get_cursor(0)[1] == 7, vim.inspect(vim.api.nvim_win_get_cursor(0)))
assert(not vim.bo[buf].modified)
assert(vim.deep_equal(vim.fn.readfile(fixture),lines))
local diffeq = vim.fn.tempname()
vim.fn.writefile({
  '<!-- часть 1: Название -->', 'Уравнение',
  '<!-- часть 2: Доказательство -->', '<p>Доказательство</p>',
  '<!-- часть 3: Сноски -->', '<section><h4>Условие деления</h4><p>Текст</p></section><section><h4>Единственность</h4><p>Текст</p></section>',
}, diffeq)
vim.system = function(args, _, done)
  assert(args[3] == 'open', vim.inspect(args))
  done({code=0,stdout=diffeq,stderr=''})
end
vim.cmd('Cards diffeq К4')
assert(vim.wait(1000, function() return vim.b.study_card == 'diffeq К4' end))
vim.ui.select = function(items, _, done)
  for _, i in ipairs(items) do if i.label == 'Сноска — Единственность' then return done(i) end end
  error(vim.inspect(items))
end
vim.cmd('CardsOutline')
local pos=vim.api.nvim_win_get_cursor(0)
assert(pos[1]==6 and pos[2]>0, vim.inspect(pos))
assert(not vim.bo.modified)
-- Regression: the test deliberately leaves the subject chooser open, then
-- invokes the same StudyCards.open entry point used by the browser handler.
local closed, stale = false, nil
vim.ui.select = function(_, _, callback)
  stale = callback
  return { close = function() closed = true; vim.schedule(function() callback('matan') end) end }
end
local real_uis = vim.api.nvim_list_uis
vim.api.nvim_list_uis = function() return {{}} end
assert(StudyCards.select() == 'ok')
assert(vim.wait(1000, function() return stale ~= nil end))
vim.system = function(args, _, done)
  assert(args[3] == 'open', 'stale picker callback executed: ' .. vim.inspect(args))
  done({code=0,stdout=fixture,stderr=''})
end
assert(StudyCards.open('matan','№1',1) == 'ok')
assert(vim.wait(1000, function() return closed and vim.b.study_card == 'matan №1' end))
vim.api.nvim_list_uis = real_uis
assert(not vim.bo.modified)
vim.fn.delete(cache,'rf')
vim.fn.delete(diffeq)
vim.fn.delete(fixture)
print('Card navigation: ok; no changes to source text')
