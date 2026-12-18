// vm/instr/force.c: force (evaluate without applying)
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ force
	 // force (11 October 2026, docs/2026-10-11_force_plan.md): `eval`
	 // without applying. `eval` applies a partial application to the
	 // values already in the frame; that is right for a call, wrong
	 // where only a value is needed (a strict field or argument,
	 // reflection, after getField). A thunk goes through the same path as in
	 // eval (eval_closure): the return executes this instruction again,
	 // on the result. A BOXED is unpacked and looked at again; everything
	 // else is a value. First an _AUX subinstruction; an opcode of its own
	 // saves the second dispatch (~2%, see the plan).
	 if (!(top.n & 1)) pc++;
	 else if (__builtin_expect(top.n & 2, 0)) pc++;
	 else if (getnp(top)->admin.type == CLOSURE) goto eval_closure;
	 else if (getnp(top)->admin.type == BOXED) top.n = sp->n = get(sp,0);
	 else pc++;
	 next;

//@ evalap
	 // evalap n (13 October 2026, docs/2026-10-11_force_plan.md, "Vervolg"):
	 // `eval` for an unknown function with n arguments of its own (below it on
	 // the stack). `eval` counts everything above `mark` (the start of the frame)
	 // as an argument; if the function got too few arguments, eval
	 // also took values that had been prepared earlier in this frame. Here only
	 // what is above `base` counts: the n arguments and, after getElems, the
	 // already bound arguments of a partial application. Exactly
	 // saturated: back to the next instruction (the result is a
	 // value). Oversaturated: back to the continuation `evalap k; return 0`
	 // for the k arguments that are left (vm/makecode.h). Until 18 October
	 // 2026 this returned to this instruction itself, which then counted n
	 // arguments again: a cell of the frame below went along into a
	 // partial application, or as an argument. Too few: wrap exactly these
	 // arguments. The rest goes as in eval.
	 if (!(top.n & 1)) pc += 2;
	 else if (__builtin_expect(top.n & 2, 0)) pc += 2;
	 else switch (getnp(top)->admin.type) {
		case CLOSURE:
			goto eval_closure;
		case BOXED:
			top.n = sp->n = get(sp,0);
			break;
		case CURRIED: {
			Cell* base = sp - pc[1] - 1;
			getElems(top);
			if (!(top.n & 1) || (top.n & 2)) {
				f.n = SR(top.n);
				na = f.func.nrargs;
				long available = sp - base - 1;
				if (na <= available) {
					sp--;
					VM_STACK_CHECK
					(++csp)->n = (uintptr_t)(pc + 2);
					(++csp)->p = hv;
					if (na < available) {
						long k = available - na;
						if (__builtin_expect(k > EVALAP_CHUNK_MAX, 0)) evalapTooMany(k);
						(++csp)->n = (uintptr_t)(evalapChunk + 4 * (k - 1));
						(++csp)->p = base;
					}
					hv = mark = sp;
					pc = (CodeWord*)(program + f.func.offset);
				} else {
					top.n = createElems(sp, sp - base, 7);
					sp = base + 1;
					sp->n = top.n;
					pc += 2;
				}
			}
			break;
		}
		default:
			pc += 2;
	 }
	 next;
