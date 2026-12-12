#!/bin/bash
# Reports Dutch words left in the Haskell lite sources (public repo plan, phase 3).
#   bash haskell_lite/check_english.sh           counts per file, exit 1 if any
#   bash haskell_lite/check_english.sh -v        also the lines
# The list holds common Dutch function words and the stems that were used in
# names.
cd "$(dirname "$0")/.."
WORDS='tekens|teken|cijfers|cijfer|spaties|eindig|onwaar|velden|dubbelzinnig|beperking|beperkingen|starre|gewenste|kopieën|uitgeschreven|haakjes|haakje|operatoren|reeks|knoop|knopen|clausule|clausules|signatuur|signaturen|omgeving|groep|afgeleide|ingebouwd|ingebouwde|vergelijking|vergelijkingen|toepassing|lijstcomprehensie|zoals|worden|wordt|heeft|hebben|maken|geval|gevallen|enz|eerst|daarna|tenzij|omdat|zodra|totdat|binnen|buiten|boven|onder|typen|patroon|patronen|klasse|klassen|veld|velden|orakel|toets|verschil|gelijk|verwacht|kreeg|tegen|groter|kleiner|lege|leeg|eerste|laatste|volgende|vorige|andere|nieuw|oud|tak|takken|stap|niveau|methode|methoden|aanroepen|lokale|lokaal|bovenaan|onderaan|klopt|vertaal|vertaling|vertalen|druk|toon|ontsuiker|wortel|blok|blokken|de|het|een|niet|naar|voor|wordt|worden|bij|zonder|maar|ook|alleen|deze|dit|dat|wat|als|dan|nog|geen|zijn|staat|staan|hier|daar|waar|elke|elk|alle|moet|moeten|kan|kunnen|met|van|uit|naam|namen|regel|regels|eerst|omdat|sinds|zoals|tussen|onder|boven|terug|aanroep|sprong|sprongen|tabel|lus|hulp|toestand|grens|waarde|waarden|fouten|fout|laden|tekst|bestand|bestanden|getal|getallen|lijst|hoort|maakt|maak|geeft|leest|schrijft|gegenereerd|genereer|instructies|volgorde|lengte|operanden|soort|aantal|vooraf|stuk|stukken|melding|toets|meting|bijwerken|groot|profiel|standaard|omzetten|ingang|rekenen|diversen|reflectie|vergelijk|regressie|zie|gaat|komt|wel|om|tot|aan|erop|erin|ervoor|daarna|eigen|oude|nieuwe|wordt|werd|zelf|kopie|gebruikt|bewaard|controle|controleer|zet|leeg|telt|tellen|zodat|nu|weer|keer|eind|ingevoegd'
# Lines that are Dutch on purpose: test_hlite_cells.py looks for the REPL's
# own error prefix "fout:" (repl_sapl is not part of Haskell lite).
ALLOW='"fout:"'
V=0; [ "${1:-}" = "-v" ] && V=1
FILES=$(git ls-files haskell_lite | grep -vE "\.(jmvm|jvb|cfp|pack)$|^haskell_lite/check_english\.sh$|/oracle/tokens$")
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
