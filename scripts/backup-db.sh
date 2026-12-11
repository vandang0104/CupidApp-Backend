#!/bin/sh
# Sao lưu database PostgreSQL của CupidApp trên VPS, giữ 7 bản mới nhất.
#
# Cách chạy tay:   ~/cupid/scripts/backup-db.sh
# Cron hằng ngày:  crontab -e  rồi thêm dòng (12:30 mỗi ngày, lúc VM thường đang bật vì auto-shutdown ban đêm):
#   30 12 * * * /home/azureuser/cupid/scripts/backup-db.sh >> /home/azureuser/backups/backup.log 2>&1
#
# pg_dump chạy BÊN TRONG container db (đã có sẵn pg_dump cùng phiên bản với server), xuất ra stdout,
# nén gzip rồi lưu ở ~/backups/cupid-YYYYMMDD-HHMM.sql.gz. Khôi phục: xem docs/giao-trinh/02-docker-vps-deploy.md.
set -eu

PROJECT_DIR="${PROJECT_DIR:-$HOME/cupid}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/backups}"
KEEP="${KEEP:-7}"

mkdir -p "$BACKUP_DIR"
cd "$PROJECT_DIR"

stamp=$(date +%Y%m%d-%H%M)
file="$BACKUP_DIR/cupid-$stamp.sql.gz"

# -T: không mở TTY (cần khi chạy từ cron). --clean --if-exists: file dump tự xóa bảng cũ trước khi tạo lại.
docker compose exec -T db pg_dump -U cupid --clean --if-exists cupid | gzip > "$file"

# Kiểm tra file không rỗng (pg_dump lỗi thì gzip vẫn tạo file ~20 byte).
size=$(stat -c %s "$file")
if [ "$size" -lt 1000 ]; then
  echo "$(date '+%F %T') LOI: bản sao lưu quá nhỏ ($size byte), xóa $file" >&2
  rm -f "$file"
  exit 1
fi

# Xóa các bản cũ, chỉ giữ $KEEP bản mới nhất.
ls -1t "$BACKUP_DIR"/cupid-*.sql.gz 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f

echo "$(date '+%F %T') OK $file ($size byte), còn $(ls -1 "$BACKUP_DIR"/cupid-*.sql.gz | wc -l) bản"
