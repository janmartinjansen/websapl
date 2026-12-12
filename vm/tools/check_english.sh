#!/bin/bash
# Reports Dutch words left in the VM sources (public repo plan, phase 3).
#   bash vm/tools/check_english.sh           counts per file, exit 1 if any
#   bash vm/tools/check_english.sh -v        also the lines
# The list holds common Dutch function words and the stems that were used in
# names. Format strings (instruction mnemonics) are not Dutch and not listed.
cd "$(dirname "$0")/../.."
WORDS='de|het|een|niet|naar|voor|wordt|worden|bij|zonder|maar|ook|alleen|deze|dit|dat|wat|als|dan|nog|geen|zijn|staat|staan|hier|daar|waar|elke|elk|alle|moet|moeten|kan|kunnen|met|van|uit|naam|namen|regel|regels|eerst|omdat|sinds|zoals|tussen|onder|boven|terug|aanroep|sprong|sprongen|tabel|lus|hulp|toestand|grens|waarde|waarden|fouten|fout|laden|tekst|bestand|bestanden|getal|getallen|lijst|hoort|maakt|maak|geeft|leest|schrijft|gegenereerd|genereer|instructies|volgorde|lengte|operanden|soort|aantal|vooraf|stuk|stukken|melding|toets|meting|bijwerken|groot|profiel|standaard|omzetten|ingang|rekenen|diversen|reflectie|vergelijk|regressie|zie|gaat|komt|wel|om|tot|aan|erop|erin|ervoor|daarna|eigen|oude|nieuwe|wordt|werd|zelf|kopie|gebruikt|bewaard|controle|controleer|zet|leeg|telt|tellen|zodat|want|nu|weer|keer|eind|ingevoegd'
# Lines that are Dutch on purpose: the Sapl blocks and markers vm/generate.cfp
# writes into link.cfp/jvb_asm.cfp/codehash.spp (they change with those files),
# the old value uit of JMVM_FUSE, the URL parameter ?tellen=1 of WebSapl.
ALLOW='GEGENEREERD|Cons "// |GOnbekend|"uit"|old uit|tellen=1'
V=0; [ "${1:-}" = "-v" ] && V=1
FILES=$(git ls-files vm | grep -vE '\.(jmvm|jvb)$|/__pycache__/|^vm/tools/genvm$|^vm/tools/check_english\.sh$')
total=0
for f in $FILES; do
  n=$(grep -iwE "($WORDS)" "$f" | grep -cvE "$ALLOW" || true)
  if [ "$n" != 0 ]; then
    total=$((total + n)); printf '%5d %s\n' "$n" "$f"
    [ $V = 1 ] && grep -niwE "($WORDS)" "$f" | grep -vE "$ALLOW" | sed 's/^/      /'
  fi
done
echo "check_english: $total lines with Dutch words"
[ $total = 0 ]
