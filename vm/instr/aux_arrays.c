// vm/instr/aux_arrays.c: _AUX: strappend/strslice/strcpy/strcmp
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ aux ArrAppend
			top.n = arrAppend(sp);
			sp--;
			sp->n = top.n;
			pc += 2;
			break;

//@ aux ArrSlice
			top.n = arrSlice(sp);
			sp -= 2;
			sp->n = top.n;
			pc += 2;
			break;

//@ aux ArrCopy
			top.n = arrCopy(sp);
			sp->n = top.n;
			pc += 2;
			break;

// strcmp a b (14 November 2026): -1, 0 or 1, lexicographic on the elements
// (unsigned), a shorter array that is a prefix first. As with
// the reflection primitives the arguments are in source order: b on top.
// Until 17 July 2026 StrCmp already existed (strcmp on C strings, commit 773f7db).
//@ aux StrCmp
			top.n = arrCompare(sp - 1, sp);
			sp--;
			sp->n = top.n;
			pc += 2;
			break;
