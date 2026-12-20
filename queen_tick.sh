#!/bin/zsh
# ai.t27.queen.tick -- the swarm heart: claims P0/P1 issues, starts lanes as T27 OS panes.
# Reinstalled 2026-10-23 after /tmp/claude-501/queen_tick.sh was wiped (exit 127).
# NOTE: `tri queen tick` lives in PR #11420 (blocked on the 40-line cap, main.rs +97);
# this tick logs the refusal and retries every 600s until that PR lands. The trigit
# verbs (claim/beat/verdict/status) already work from master and run now.
export PATH="$HOME/.local/bin:$PATH"
export T27C="$HOME/.local/bin/t27c"
export T27OS_PTY="/Users/playom/t27os-0.1.3-build-4472/t27os-pty"
cd /Users/playom/t27 || exit 1
exec /Users/playom/.local/bin/tri-queen queen tick --host "$(hostname -s)" >> "$HOME/.t27os/queen_tick.log" 2>&1
