// vm/instr/eval.c: evaluation, function values and creating heap objects
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ eval
   // eval and apply combined in one instruction
	 // Bit 0 first as before the char tag (int/float: straight through), only
	 // then bit 1 (char): this way the char tag costs the int path nothing (measured,
	 // plan §2.7).
	 if (!(top.n & 1)) 	pc++;
	 else if (__builtin_expect(top.n & 2, 0)) pc++;
	 else 			{ //printf("type = %d\n",getnp(top)->admin.type);
	 switch (getnp(top)->admin.type)   {
		case VALUE: case RECORD: case CONSTR: case STR:
			pc++;
			break;
		case BOXED:
			top.n = sp->n = get(sp,0);
			break;
		case CLOSURE:
		eval_closure:   // also from force (11 October 2026)
			// Stack check (7 October 2026): a long chain of thunks (e.g. a
			// lazy foldl accumulator) grows here without allocating, and the
			// check in createElems then never got its turn: a
			// segfault instead of a (catchable) stack overflow.
			if (__builtin_expect(stack + stacksize - sp < stacksize / 10, 0)) vmStackOverflow(sp);
			(++sp)->n = top.n;
			getElems(top);
			f.n = SR(top.n);
			sp--;
			VM_STACK_CHECK
			(++csp)->n = (uintptr_t)(pc);
			(++csp)->p = hv;
			(++csp)->n = (uintptr_t)(tmp);
			(++csp)->p = hv;
			hv = mark  = sp;
			pc = (CodeWord*)(program + f.func.offset);
			break;
	    case CURRIED:
			getElems(top);
			if (!(top.n & 1) || (top.n & 2))  {
				f.n = SR(top.n);
                na = f.func.nrargs;
                if (na <= sp - mark - 1) {
                    sp--;
                    VM_STACK_CHECK
                    (++csp)->n = (uintptr_t)(pc);
                    (++csp)->p = hv;
                    hv = mark  = sp;
                    pc = (CodeWord*)(program + f.func.offset);
                } else { //printf("=");
                    top.n = createElems(sp,sp-mark,7);
                    sp = hv + 1;
                    sp->n = top.n;
                    pc++;
                }
			}
			break;
		}
	}
    next;

//@ pushfuncnr
     // Deliberately without `next`: pushfuncnr falls through into create. gen1 always writes
     // pushfunc directly before a create (the function as the last field of
     // the thunk or closure), and this way the pair costs one dispatch. makeCode
     // checks at load time that a create follows (vm/makecode.h). The
     // pair counts as one instruction in `instr executed` and is one step in the
     // runswitch-debug trace.
     f.func.nrargs = pc[1];
     f.func.offset = pc[2];
     top.n = (++sp)->n = SL(f.n);
     pc += 3;

//@ create
     VM_COUNT_CREATE
     top.n = createElems(sp,pc[1],pc[2]);
     sp -= pc[1] - 1;
     sp->n = top.n;
     pc += 3;
     next;

//@ _boxvalue
     boxupdate(sp-1,top.n); // writes result eval closure to first element of closure array (boxes it)
     getp(sp-1)->admin.type = BOXED;
     getp(sp-1)->admin.size = 2;
     hv     = (csp--)->p;
     pc     = (CodeWord*)((csp--)->n);
     (--sp)->n = top.n;
     next;

//@ ccreate
      VM_COUNT_CREATE
      top.n = createCElems(sp,pc[1],pc[2],pc[3],pc[4]);
      sp -= pc[1] - 1;
      sp->n = top.n;
      pc += 5;
      next;
