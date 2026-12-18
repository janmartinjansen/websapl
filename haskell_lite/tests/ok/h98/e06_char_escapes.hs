-- Haskell 98 report ch. 12 (module Char): showLitChar, lexLitChar and
-- readLitChar, and show/read of characters and strings with every escape.
import Data.Char

main :: IO ()
main = do
  putStrLn (concatMap (\c -> showLitChar c "") ['\0', '\1', '\7', '\8', '\9', '\10', '\13', '\14', '\27', '\31', '\127', '\200', 'a', '\\', '"', '\''])
  print ['\0', '\SOH', '\DEL', '\200', '\1234', 'x']
  print "\SO\&H\SOH\1234\&5 tab\there\"quote\\"
  print (map ord "\x41\o101\65\^A\^Z\NUL\SP\&!")
  print (lexLitChar "\\nabc", lexLitChar "\\123xyz", lexLitChar "\\SOHx", lexLitChar "\\SOx", lexLitChar "\\^Bq", lexLitChar "abc")
  print (readLitChar "\\nabc", readLitChar "\\123xyz", readLitChar "\\SOHx", readLitChar "\\x41!", readLitChar "\\o101.", readLitChar "\\DEL")
  print (read "'\\SOH'" :: Char, read "\"a\\&b\\1234\\&5\\^C\\DEL\"" :: String)
  print (map (\c -> read (show c) == c) ['\0' .. '\300'])
  print (all (\s -> read (show s) == s) ["\SO" ++ "H", "\1234" ++ "5", "plain", "\t\n"])
