// vm/instr/aux_basis.c: _AUX: values, chars, CAFs and type tests
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ aux IsValue
			if ((sp->n & 3) == 1) pc += pc[2];
			else pc += 3;
			break;

//@ aux GetType
			top.n = sp->n = SL(PCell(SR(top.n))->admin.type);
			pc += 2;
			break;

//@ aux NewArray
			top.n = createArray(sp,pc[2]);
			pc += 3;
			break;

//@ aux Ord
		 // char -> int (an int or bool keeps its value), 5 October 2026
			top.n = sp->n = SL(getval(sp));
			pc += 2;
			break;

//@ aux Chr
		 // int -> char
			top.n = sp->n = SLC(getval(sp));
			pc += 2;
			break;

//@ aux PushCaf
		 // CAF pc[2]: the shared thunk from the CAF table
			top.n = (++sp)->n = cafTab.cells[pc[2]].n;
			pc += 3;
			break;

//@ aux Pop
		 // drop the top value (after the left side of `a <#> b`)
			sp--;
			top.n = sp->n;
			pc += 2;
			break;

//@ aux SetCaf
		 // the prologue: the thunk on top becomes CAF pc[2]
			cafTableSet(cafTab, pc[2], *sp);
			sp--;
			top.n = sp->n;
			pc += 3;
			break;

//@ aux IsType
			if (PCell(SR(top.n))->admin.type == pc[2]) pc += pc[3];
			else pc += 4;
			break;
