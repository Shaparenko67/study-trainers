" Colours of a trainer card: formulas, tags that keep the layout, footnote marks.
if exists('b:current_syntax') | finish | endif
syntax sync fromstart
syntax match  studyCommand /\\\%(\a\+\|.\)/ contained
syntax match  studyMark /[{}^_&]/ contained
syntax region studyMath matchgroup=studyMark start=/\$/ skip=/\\\$/ end=/\$/ contains=studyCommand,studyMark
syntax region studyMath matchgroup=studyMark start=/\$\$/ end=/\$\$/ contains=studyCommand,studyMark
syntax match  studyTag /<\/\?\a[^<>]*>/
syntax match  studyNote /⟦\d\+⟧/
syntax match  studyCode /`[^`]\+`/
syntax match  studyInfo /^<!-- .* -->$/
syntax match  studyPart /^<!-- часть \d\+: .*-->$/
highlight default link studyMath String
highlight default link studyCommand Function
highlight default link studyMark Delimiter
highlight default link studyTag Comment
highlight default link studyNote Todo
highlight default link studyCode Constant
highlight default link studyInfo Comment
highlight default link studyPart Title
let b:current_syntax = 'studycard'
