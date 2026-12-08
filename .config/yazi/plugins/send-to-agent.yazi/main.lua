local M = {}

local targets = ya.sync(function()
	local paths = {}
	for _, url in pairs(cx.active.selected) do
		paths[#paths + 1] = tostring(url.path)
	end
	if #paths == 0 and cx.active.current.hovered then
		paths[1] = tostring(cx.active.current.hovered.path)
	end
	return paths
end)

local function notify(content, level)
	ya.notify { title = "Send to agent", content = content, timeout = 5, level = level }
end

-- agent の入力欄の内容は読み取れないため、この yazi から追記した内容を一覧表示用に記録しておく
local sent_entries = ya.sync(function(state) return state.entries or {} end)

local record_sent = ya.sync(function(state, text)
	state.entries = state.entries or {}
	state.entries[#state.entries + 1] = text
	return #state.entries
end)

local function show_list()
	local entries = sent_entries()
	if #entries == 0 then
		return notify("まだ agent の入力欄へ追記していない", "info")
	end
	local lines = {}
	for i, text in ipairs(entries) do
		lines[i] = ui.Line(string.format("%d. %s", i, text))
	end
	ya.confirm {
		pos = { "center", w = 100, h = math.min(#lines + 4, 30) },
		title = ui.Line(string.format("agent の入力欄に追記したコメント (%d 件)", #lines)),
		body = ui.Text(lines):align(ui.Align.LEFT):wrap(ui.Wrap.YES),
	}
end

-- agent は yazi を起動した pane の directory で動いているため、その directory からの相対パスで渡す
local function relative(path, base)
	if base and path:sub(1, #base + 1) == base .. "/" then
		return path:sub(#base + 2)
	end
	return path
end

-- herdr は結果を JSON で stdout に出すため、yazi の画面に流れないよう output() で受け取る
local function herdr(args)
	local output, err = Command("herdr"):arg(args):output()
	if not output then
		return "herdr を実行できない: " .. tostring(err)
	elseif not output.status.success then
		return "herdr の実行に失敗した: " .. output.stderr
	end
end

-- hc には Enter を押さずにテキストを入力する手段がないため、クリップボード経由で起動元の terminal にテキストをペーストし、その後クリップボードに以前入っていたテキストを戻す。
local PASTE = [[
export LC_ALL=en_US.UTF-8
target=$1 self=$2 text=$3 newline=$4
tpane=$(herdr-app ls | jq -r --arg t "$target" 'first(.. | objects | select(.terminal? == $t) | .pane) // empty')
if [ -z "$tpane" ]; then
	echo "起動元の terminal が見つからない: $target" >&2
	exit 1
fi
if [ "$newline" = 1 ]; then
	herdr-app do terminal.send_key "$(jq -nc --arg t "$target" '{keys: "shift-enter", terminal: $t}')" >/dev/null || exit 1
fi
saved=$(pbpaste; echo x)
saved=${saved%x}
printf '%s' "$text" | pbcopy
herdr-app do pane.focus --terminal "$target" >/dev/null
# 他の terminal にテキストが入力されないよう、フォーカスが起動元の terminal に移ったことを確認してからペーストする。
if [ "$(herdr-app status | jq -r .focused_pane)" = "$tpane" ]; then
	herdr-app do terminal.paste >/dev/null
	ok=$?
else
	echo "起動元の terminal に focus を移せなかったため、ペーストを中止した" >&2
	ok=1
fi
[ -n "$self" ] && herdr-app do pane.focus --terminal "$self" >/dev/null
printf '%s' "$saved" | pbcopy
exit $ok
]]

local function paste_to(source, text, newline)
	local args = { "-c", PASTE, "sh", source, os.getenv("HC_TERMINAL_ID") or "", text, newline and "1" or "0" }
	local output, err = Command("sh"):arg(args):output()
	if not output then
		return "sh を実行できない: " .. tostring(err)
	elseif not output.status.success then
		return output.stderr
	end
end

function M:entry(job)
	if job.args[1] == "list" then
		return show_list()
	end

	ya.emit("escape", { visual = true })

	-- herdr の custom command から起動したときだけ、起動元の pane の ID が渡される
	local pane = os.getenv("HERDR_ACTIVE_PANE_ID")
	-- NOTE: herdr-app の prefix mod は、pane ID の代わりに起動元の terminal のアドレスを渡す。herdr-app とクリップボードはこのコンピュータ上でのみアクセスできるため、この処理はこのコンピュータ上の pane に対してのみ行われる。
	local source = os.getenv("HERDR_APP_SOURCE_TERMINAL")
	if not pane and not source then
		return notify("送り先の pane が渡されていない", "warn")
	end

	local paths = targets()
	if #paths == 0 then
		return
	end

	local comment, event = ya.input {
		pos = { "top-center", y = 2, w = 80 },
		title = string.format("Comment for %d file(s) (empty to send paths only):", #paths),
	}
	if event ~= 1 then
		return
	end

	local base = os.getenv("HERDR_ACTIVE_PANE_CWD") or os.getenv("HERDR_APP_SOURCE_CWD")
	local mentions = {}
	for i, path in ipairs(paths) do
		mentions[i] = "@" .. relative(path, base)
	end
	local text = table.concat(mentions, " ")
	if comment ~= "" then
		text = text .. " " .. comment
	end

	-- 2 件目からは Shift+Enter で改行し、コメントを 1 行ずつ並べる。Enter は agent への送信になるため使わない
	if source and not pane then
		local err = paste_to(source, text, #sent_entries() > 0)
		if err then
			return notify(err, "error")
		end
	else
		if #sent_entries() > 0 then
			local err = herdr({ "pane", "send-keys", pane, "shift+enter" })
			if err then
				return notify(err, "error")
			end
		end
		local err = herdr({ "pane", "send-text", pane, text })
		if err then
			return notify(err, "error")
		end
	end

	-- 続けて別のファイルにコメントできるよう yazi は閉じない。agent への送信は入力欄で確認してから行う
	local n = record_sent(text)
	ya.emit("escape", { select = true })
	notify(string.format("%d 件目を agent の入力欄に追記した。C で一覧、q で戻る", n), "info")
end

return M
