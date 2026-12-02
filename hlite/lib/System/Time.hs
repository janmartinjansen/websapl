-- System.Time (Haskell 98 report ch. 18, module Time), for Haskell lite,
-- after GHC's old-time package. The clock is the VM's sysClock (2 December
-- 2026). Local time uses the current offset from UTC for every moment (no
-- time zone rules: a date in the other half of the year gets the same
-- offset), and ctTZName is "UTC" or the offset ("UTC+01:00"), not a zone
-- name. Also normalizeTimeDiff and noTimeDiff, as in GHC.
module System.Time (ClockTime, Month(..), Day(..), CalendarTime(..), TimeDiff(..),
                    noTimeDiff, getClockTime, addToClockTime, diffClockTimes,
                    normalizeTimeDiff, toCalendarTime, toUTCTime, toClockTime,
                    calendarTimeToString, formatCalendarTime) where

import Data.Ix
import System.Locale

-- Seconds since 1970-01-01 UTC and picoseconds.
data ClockTime = TOD Integer Integer deriving (Eq, Ord)

instance Show ClockTime where
  showsPrec _ t = showString (calendarTimeToString (localCal (localOffset_ ()) t))

data Month = January | February | March | April | May | June | July | August
           | September | October | November | December
           deriving (Eq, Ord, Enum, Bounded, Read, Show)

data Day = Sunday | Monday | Tuesday | Wednesday | Thursday | Friday | Saturday
         deriving (Eq, Ord, Enum, Bounded, Read, Show)

instance Ix Month where
  range (a, b) = [a .. b]
  index (a, b) c
    | a <= c && c <= b = fromEnum c - fromEnum a
    | otherwise = error "Ix.index: index out of range"
  inRange (a, b) c = a <= c && c <= b

instance Ix Day where
  range (a, b) = [a .. b]
  index (a, b) c
    | a <= c && c <= b = fromEnum c - fromEnum a
    | otherwise = error "Ix.index: index out of range"
  inRange (a, b) c = a <= c && c <= b

data CalendarTime = CalendarTime {
    ctYear :: Int,
    ctMonth :: Month,
    ctDay :: Int,
    ctHour :: Int,
    ctMin :: Int,
    ctSec :: Int,
    ctPicosec :: Integer,
    ctWDay :: Day,
    ctYDay :: Int,
    ctTZName :: String,
    ctTZ :: Int,
    ctIsDST :: Bool
  } deriving (Eq, Ord, Read, Show)

data TimeDiff = TimeDiff {
    tdYear :: Int,
    tdMonth :: Int,
    tdDay :: Int,
    tdHour :: Int,
    tdMin :: Int,
    tdSec :: Int,
    tdPicosec :: Integer
  } deriving (Eq, Ord, Read, Show)

noTimeDiff :: TimeDiff
noTimeDiff = TimeDiff 0 0 0 0 0 0 0

getClockTime :: IO ClockTime
getClockTime = do
  t <- sysClock_ 0
  let (s, us) = toInteger t `divMod` 1000000
  return (TOD s (us * 1000000))

-- as GHC: years and months on the calendar (in UTC), the rest in seconds
addToClockTime :: TimeDiff -> ClockTime -> ClockTime
addToClockTime (TimeDiff year mon day hour minute sec psec) (TOD cSec cPsec) =
  let secDiff = toInteger sec + 60 * toInteger minute + 3600 * toInteger hour
                + 24 * 3600 * toInteger day
      (dSec, dPsec) = (cPsec + psec) `quotRem` 1000000000000
      cal = toUTCTime (TOD (cSec + secDiff + dSec) dPsec)
      (rYr, rMon) = mon `quotRem` 12
      newMon = fromEnum (ctMonth cal) + rMon
      (month', yrDiff)
        | newMon < 0 = (toEnum (12 + newMon), -1)
        | newMon > 11 = (toEnum (newMon `mod` 12), 1)
        | otherwise = (toEnum newMon, 0)
      year' = ctYear cal + year + rYr + yrDiff
  in toClockTime cal { ctMonth = month', ctYear = year' }

diffClockTimes :: ClockTime -> ClockTime -> TimeDiff
diffClockTimes (TOD sa pa) (TOD sb pb) =
  noTimeDiff { tdSec = fromInteger (sa - sb), tdPicosec = pa - pb }

normalizeTimeDiff :: TimeDiff -> TimeDiff
normalizeTimeDiff td =
  let rest0 = toInteger (tdSec td) + 60 * (toInteger (tdMin td) + 60 * (toInteger (tdHour td)
                + 24 * (toInteger (tdDay td) + 30 * toInteger (tdMonth td) + 365 * toInteger (tdYear td))))
      (years, rest1) = rest0 `quotRem` (365 * 24 * 3600)
      (months', rest2) = rest1 `quotRem` (30 * 24 * 3600)
      (days, rest3) = rest2 `quotRem` (24 * 3600)
      (hours, rest4) = rest3 `quotRem` 3600
      (mins, secs) = rest4 `quotRem` 60
  in td { tdYear = fromInteger years, tdMonth = fromInteger months', tdDay = fromInteger days,
          tdHour = fromInteger hours, tdMin = fromInteger mins, tdSec = fromInteger secs }

toCalendarTime :: ClockTime -> IO CalendarTime
toCalendarTime t = do
  off <- sysClock_ 3
  return (localCal off t)

toUTCTime :: ClockTime -> CalendarTime
toUTCTime = localCal 0

-- The fields read as a time in zone ctTZ; ctWDay and ctYDay are ignored, a
-- day past the end of its month runs on into the next.
toClockTime :: CalendarTime -> ClockTime
toClockTime cal =
  let days = daysFromCivil (ctYear cal) (fromEnum (ctMonth cal) + 1) (ctDay cal)
      secs = toInteger days * 86400
             + toInteger (ctHour cal * 3600 + ctMin cal * 60 + ctSec cal)
             - toInteger (ctTZ cal)
  in TOD secs (ctPicosec cal)

calendarTimeToString :: CalendarTime -> String
calendarTimeToString = formatCalendarTime defaultTimeLocale "%c"

formatCalendarTime :: TimeLocale -> String -> CalendarTime -> String
formatCalendarTime l fmt cal = doFmt fmt
  where
    year = ctYear cal
    mon = ctMonth cal
    day = ctDay cal
    hour = ctHour cal
    minute = ctMin cal
    sec = ctSec cal
    wday = ctWDay cal
    yday = ctYDay cal
    doFmt ('%' : '-' : cs) = doFmt ('%' : cs)
    doFmt ('%' : '_' : cs) = doFmt ('%' : cs)
    doFmt ('%' : c : cs) = decode c ++ doFmt cs
    doFmt (c : cs) = c : doFmt cs
    doFmt "" = ""
    decode c = case c of
      'A' -> fst (wDays l !! fromEnum wday)
      'a' -> snd (wDays l !! fromEnum wday)
      'B' -> fst (months l !! fromEnum mon)
      'b' -> snd (months l !! fromEnum mon)
      'h' -> snd (months l !! fromEnum mon)
      'C' -> show2 (year `quot` 100)
      'c' -> doFmt (dateTimeFmt l)
      'D' -> doFmt "%m/%d/%y"
      'd' -> show2 day
      'e' -> show2' day
      'F' -> doFmt "%Y-%m-%d"
      'H' -> show2 hour
      'I' -> show2 (to12 hour)
      'j' -> show3 (yday + 1)
      'k' -> show2' hour
      'l' -> show2' (to12 hour)
      'M' -> show2 minute
      'm' -> show2 (fromEnum mon + 1)
      'n' -> "\n"
      'p' -> (if hour < 12 then fst else snd) (amPm l)
      'R' -> doFmt "%H:%M"
      'r' -> doFmt (time12Fmt l)
      'T' -> doFmt "%H:%M:%S"
      't' -> "\t"
      'S' -> show2 sec
      's' -> let TOD s _ = toClockTime cal in show s
      'U' -> show2 ((yday + 7 - fromEnum wday) `div` 7)
      'u' -> show (let n = fromEnum wday in if n == 0 then 7 else n)
      'V' -> show2 (isoWeek year yday (fromEnum wday))
      'W' -> show2 ((yday + 7 - (if fromEnum wday > 0 then fromEnum wday - 1 else 6)) `div` 7)
      'w' -> show (fromEnum wday)
      'X' -> doFmt (timeFmt l)
      'x' -> doFmt (dateFmt l)
      'Y' -> show year
      'y' -> show2 (year `rem` 100)
      'Z' -> ctTZName cal
      '%' -> "%"
      _ -> [c]

-- == Helpers ==

show2, show2', show3 :: Int -> String
show2 x = let x' = x `rem` 100 in if x' < 10 then '0' : show x' else show x'
show2' x = let x' = x `rem` 100 in if x' < 10 then ' ' : show x' else show x'
show3 x = show (x `quot` 100) ++ show2 (x `rem` 100)

to12 :: Int -> Int
to12 h = let h' = h `mod` 12 in if h' == 0 then 12 else h'

-- ISO 8601 week number (Monday first; week 1 holds the first Thursday)
isoWeek :: Int -> Int -> Int -> Int
isoWeek y yday wd =
  let iw = if wd == 0 then 7 else wd
      w = (yday + 1 - iw + 10) `div` 7
  in if w < 1 then weeksIn (y - 1) else if w > weeksIn y then 1 else w

weeksIn :: Int -> Int
weeksIn y = if p y == 4 || p (y - 1) == 3 then 53 else 52
  where p yr = (yr + yr `div` 4 - yr `div` 100 + yr `div` 400) `mod` 7

-- A moment in the zone with offset off (seconds east of UTC).
localCal :: Int -> ClockTime -> CalendarTime
localCal off (TOD s ps) =
  let (days, secOfDay) = (s + toInteger off) `divMod` 86400
      d = fromInteger days
      (y, m, md) = civilFromDays d
      sod = fromInteger secOfDay
  in CalendarTime { ctYear = y, ctMonth = toEnum (m - 1), ctDay = md,
                    ctHour = sod `div` 3600, ctMin = (sod `mod` 3600) `div` 60, ctSec = sod `mod` 60,
                    ctPicosec = ps, ctWDay = toEnum ((d + 4) `mod` 7),
                    ctYDay = d - daysFromCivil y 1 1, ctTZName = tzName off, ctTZ = off,
                    ctIsDST = False }

tzName :: Int -> String
tzName 0 = "UTC"
tzName off = "UTC" ++ (if off < 0 then "-" else "+") ++ two (a `div` 3600) ++ ":" ++ two ((a `mod` 3600) `div` 60)
  where a = abs off
        two n = if n < 10 then '0' : show n else show n

-- Days since 1970-01-01 and back (proleptic Gregorian calendar; after
-- Howard Hinnant's "chrono-compatible low-level date algorithms").
daysFromCivil :: Int -> Int -> Int -> Int
daysFromCivil y0 m d =
  let y = if m <= 2 then y0 - 1 else y0
      era = y `div` 400
      yoe = y - era * 400
      doy = (153 * (if m > 2 then m - 3 else m + 9) + 2) `div` 5 + d - 1
      doe = yoe * 365 + yoe `div` 4 - yoe `div` 100 + doy
  in era * 146097 + doe - 719468

civilFromDays :: Int -> (Int, Int, Int)
civilFromDays z0 =
  let z = z0 + 719468
      era = z `div` 146097
      doe = z - era * 146097
      yoe = (doe - doe `div` 1460 + doe `div` 36524 - doe `div` 146096) `div` 365
      doy = doe - (365 * yoe + yoe `div` 4 - yoe `div` 100)
      mp = (5 * doy + 2) `div` 153
      d = doy - (153 * mp + 2) `div` 5 + 1
      m = if mp < 10 then mp + 3 else mp - 9
  in (yoe + era * 400 + (if m <= 2 then 1 else 0), m, d)
