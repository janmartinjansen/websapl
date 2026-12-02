-- System.Locale (Haskell 98 report ch. 19, module Locale), for Haskell lite:
-- the time locale that System.Time's formatCalendarTime uses.
module System.Locale (TimeLocale(..), defaultTimeLocale) where

data TimeLocale = TimeLocale {
    wDays :: [(String, String)],
    months :: [(String, String)],
    amPm :: (String, String),
    dateTimeFmt :: String,
    dateFmt :: String,
    timeFmt :: String,
    time12Fmt :: String
  } deriving (Eq, Ord, Show)

defaultTimeLocale :: TimeLocale
defaultTimeLocale = TimeLocale {
    wDays = [("Sunday", "Sun"), ("Monday", "Mon"), ("Tuesday", "Tue"),
             ("Wednesday", "Wed"), ("Thursday", "Thu"), ("Friday", "Fri"),
             ("Saturday", "Sat")],
    months = [("January", "Jan"), ("February", "Feb"), ("March", "Mar"),
              ("April", "Apr"), ("May", "May"), ("June", "Jun"),
              ("July", "Jul"), ("August", "Aug"), ("September", "Sep"),
              ("October", "Oct"), ("November", "Nov"), ("December", "Dec")],
    amPm = ("AM", "PM"),
    dateTimeFmt = "%a %b %e %H:%M:%S %Z %Y",
    dateFmt = "%m/%d/%y",
    timeFmt = "%H:%M:%S",
    time12Fmt = "%I:%M:%S %p"
  }
