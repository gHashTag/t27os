set -euo pipefail
umask 077
D="$HOME/.t27os/keys"
F="$D/t27_bot.env"
C=$(grep -h '^TELEGRAM_ADMIN_CHAT_ID=' "$D/secrets.env" 2>/dev/null | head -1 | cut -d= -f2- || true)
[ -n "$C" ] || read -r -p "TELEGRAM_ADMIN_CHAT_ID: " C
read -r -s -p "TELEGRAM_BOT_TOKEN (скрытый ввод): " T; echo
[ -n "$T" ] || { echo "токен пуст, выход"; exit 1; }
printf 'TELEGRAM_BOT_TOKEN=%s\nTELEGRAM_ADMIN_CHAT_ID=%s\n' "$T" "$C" > "$F"
chmod 600 "$F"
echo "Записано: $F"
sed 's/=.*/=<скрыто>/' "$F"
