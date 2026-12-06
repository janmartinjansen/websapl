-- System.CPUTime (Haskell 98 report ch. 20, module CPUTime), for Haskell
-- lite: the VM's sysClock 1 (2 December 2026), in microseconds. In the
-- browser that is the elapsed time, not the CPU time.
module System.CPUTime (getCPUTime, cpuTimePrecision) where

-- in picoseconds
getCPUTime :: IO Integer
getCPUTime = do
  t <- sysClock_ 1
  return (toInteger t * 1000000)

cpuTimePrecision :: Integer
cpuTimePrecision = 1000000
