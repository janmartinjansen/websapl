-- Haskell 98 section E: the modules Time, Locale and CPUTime (library
-- modules on the VM's clock, 2 December 2026). GHC no longer ships these
-- (old-time), so the expected output is e04_time.expected; it was checked
-- against Python's datetime. Only the deterministic parts are printed.
import Time
import Locale
import CPUTime

main :: IO ()
main = do
  let cal = CalendarTime 2026 December 2 14 5 9 0 Sunday 0 "UTC" 0 False
      t = toClockTime cal
      u = toUTCTime t
  print u
  putStrLn (calendarTimeToString u)
  putStrLn (formatCalendarTime defaultTimeLocale "%A %d %B %Y, %I:%M %p, day %j, week %U/%W/%V, %s" u)
  putStrLn (formatCalendarTime defaultTimeLocale "%D %T %R %F %e|%k|%l %y %C %u %w %h %Z %%" u)
  print (toUTCTime (addToClockTime (TimeDiff 0 3 10 0 0 0 0) t))
  print (toUTCTime (addToClockTime (TimeDiff 1 (-14) 0 25 0 0 0) t))
  print (diffClockTimes (toClockTime cal { ctDay = 25 }) t)
  print (normalizeTimeDiff (diffClockTimes (toClockTime cal { ctYear = 2027 }) t))
  print (toUTCTime (toClockTime (CalendarTime 2024 February 29 23 59 59 0 Monday 0 "" 3600 False)))
  print (map (ctWDay . toUTCTime . toClockTime) [cal { ctYear = y, ctMonth = January, ctDay = 1 } | y <- [1900, 1970, 2000, 2100]])
  print (range (March, June), index (Monday, Friday) Wednesday, [minBound .. maxBound :: Day])
  print (read "October" :: Month, t < addToClockTime noTimeDiff { tdSec = 1 } t)
  now <- getClockTime
  c <- toCalendarTime now
  print (ctYear c >= 2026, toClockTime c == now, toClockTime (toUTCTime now) == now)
  cpu <- getCPUTime
  print (cpu >= 0, cpuTimePrecision)
