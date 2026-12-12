// vm/instr/aux_reflection.c: _AUX: reflection on values and functions
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ aux GetTypeId
		 {
			Cell arg = *sp;
			if (isint(&arg)) {
				sp->n = SL(1); // Int
			} else if (isflt(&arg)) {
				sp->n = SL(2); // Float
			} else if (ischr(&arg)) {
				sp->n = -(1LL << SD); // Char: typeId -1 (TYPE_CHAR; ADT ids start at 5)
			} else if (isptr(&arg)) {
				PCell p = getp(&arg);
				if (p->admin.type == CONSTR) {
					sp->n = SL(p->admin.type_id);
				} else if (p->admin.type == STR) {
					sp->n = SL(3); // String
				} else if (p->admin.type == CLOSURE || p->admin.type == CURRIED || p->admin.type == FUNCTION) {
					sp->n = SL(4); // Function / Closure
				} else {
					sp->n = SL(0);
				}
			} else {
				sp->n = SL(0);
			}
			top.n = sp->n;
			pc += 2;
			break;
		 }

//@ aux GetConstrName GetFuncName
		 {
			Cell arg = *sp;
			if (isptr(&arg)) {
				PCell p = getp(&arg);
				if (p->admin.type == CONSTR) {
					const char* cname = getConstrNameById(p->admin.type_id, p->admin.aux);
					sp->n = createString(sp, cname);
					top.n = sp->n;
				} else if (p->admin.type == CLOSURE || p->admin.type == CURRIED || p->admin.type == FUNCTION) {
					long lbl_idx = 0;
					if (p->admin.type == FUNCTION) {
						lbl_idx = (p + 1)->func.offset;
					} else {
						Cell fc;
						fc.n = SR((p + p->admin.size - 1)->n);
						lbl_idx = fc.func.offset;
					}
					// offset == -1 marks a CURRIED cell wrapping a not-yet-
					// fully-applied constructor (Lookup's found_constr,
					// arity>0 branch - the only place offset is ever set to
					// -1); Sapl itself rejects bare/curried constructors in
					// normal code (see generate's Constr ErrInstr case), so
					// this can only be a lookup'd constructor, never a real
					// function. Its name lives in the constructor table,
					// keyed by the cell's own type_id/aux, not by label.
					const char* fname = (lbl_idx == -1)
						? getConstrNameById(p->admin.type_id, p->admin.aux)
						: getFuncNameByLabelIdx((int)lbl_idx);
					sp->n = createString(sp, fname);
					top.n = sp->n;
				}
			}
			pc += 2;
			break;
		 }
		 // funcAddr v (11 October 2026): the address (the label_idx) of the function
		 // behind a function value, also for a partial application; -1
		 // for anything else (also a partially applied constructor, which
		 // has offset -1). This way Sapl can find a function value in the
		 // metadata (the REPL's Img, @meta:funcs).

//@ aux FuncAddr
		 {
			Cell arg = *sp;
			long addr = -1;
			if (isptr(&arg)) {
				PCell p = getp(&arg);
				if (p->admin.type == FUNCTION) addr = (p + 1)->func.offset;
				else if (p->admin.type == CLOSURE || p->admin.type == CURRIED) {
					Cell fc;
					fc.n = SR((p + p->admin.size - 1)->n);
					addr = fc.func.offset;
				}
			}
			sp->n = SL(addr);
			top.n = sp->n;
			pc += 2;
			break;
		 }
		 // fieldIsValue obj i (11 October 2026): 1 if field i (the same
		 // numbering as getField) is already a value, 0 if it is a suspended
		 // application (CLOSURE) or i is outside the fields. The field is
		 // not evaluated: this way Sapl can show the bound arguments of a
		 // partial application without forcing a lazy argument.

//@ aux FieldIsValue
		 {
			long idx = SR(sp->n);
			Cell obj = *(sp - 1);
			long res = 0;
			if (isptr(&obj)) {
				PCell p = getp(&obj);
				Cell f; f.n = 0;
				int ok = 0;
				if (p->admin.type == CONSTR) {
					long n = p->admin.size - 1;
					if (idx >= 0 && idx < n) { f = *(p + p->admin.size - 1 - idx); ok = 1; }
				} else if (p->admin.type == CURRIED || p->admin.type == CLOSURE) {
					long n = p->admin.size - 2;
					if (idx >= 0 && idx < n) { f = *(p + 1 + idx); ok = 1; }
				}
				if (ok) res = (!isptr(&f) || getp(&f)->admin.type != CLOSURE) ? 1 : 0;
			}
			sp--;
			sp->n = SL(res);
			top.n = sp->n;
			pc += 2;
			break;
		 }

//@ aux GetFuncArity
		 {
			Cell arg = *sp;
			if (isptr(&arg)) {
				PCell p = getp(&arg);
				if (p->admin.type == CLOSURE || p->admin.type == CURRIED || p->admin.type == FUNCTION) {
					long lbl_idx = 0;
					int base_arity = 0;
					if (p->admin.type == FUNCTION) {
						lbl_idx = (p + 1)->func.offset;
						base_arity = (p + 1)->func.nrargs;
					} else {
						Cell fc;
						fc.n = SR((p + p->admin.size - 1)->n);
						lbl_idx = fc.func.offset;
						base_arity = fc.func.nrargs;
					}
					FunctionDescriptor* fd = getFunctionByLabelIdx((int)lbl_idx);
					if (fd) {
						sp->n = SL(fd->arity);
					} else {
						sp->n = SL(base_arity);
					}
				} else if (p->admin.type == CONSTR) {
					sp->n = SL(p->admin.nrargs);
				} else {
					sp->n = SL(0);
				}
			} else {
				sp->n = SL(0);
			}
			top.n = sp->n;
			pc += 2;
			break;
		 }

//@ aux GetFuncRemaining
		 {
			Cell arg = *sp;
			if (isptr(&arg)) {
				PCell p = getp(&arg);
				if (p->admin.type == CLOSURE || p->admin.type == CURRIED) {
					Cell fc;
					fc.n = SR((p + p->admin.size - 1)->n);
					long lbl_idx = fc.func.offset;
					int base_arity = fc.func.nrargs;
					FunctionDescriptor* fd = getFunctionByLabelIdx((int)lbl_idx);
					int total_arity = (fd && fd->arity > 0) ? fd->arity : base_arity;
					int num_bound_args = (p->admin.size - 1) - 1;
					int rem = total_arity - num_bound_args;
					if (rem < 0) rem = 0;
					sp->n = SL(rem);
				} else if (p->admin.type == FUNCTION) {
					Cell fc = *(p + 1);
					sp->n = SL(fc.func.nrargs);
				} else {
					sp->n = SL(0);
				}
			} else {
				sp->n = SL(0);
			}
			top.n = sp->n;
			pc += 2;
			break;
		 }

//@ aux Pack
		 // pack x (24 October 2026): the value x (already evaluated up to the
		 // outermost constructor) as text, without forcing the rest; see
		 // dynPackValue in vm/dynamics.h. After the call set sp and top
		 // again: making the string may do a GC.
		 {
			long long r = dynPackValue(sp, sp, -1);
			sp->n = r;
			top.n = r;
			pc += 2;
			break;
		 }

//@ aux PackMax
		 // packMax max x: like pack, but "" if x has more than max nodes.
		 // Order as the other reflection primitives: x on top, max below it.
		 {
			long max = SR((sp - 1)->n);
			long long r = dynPackValue(sp, sp, max);
			sp--;
			sp->n = r;
			top.n = r;
			pc += 2;
			break;
		 }

//@ aux Unpack
		 // unpack s: the value back from the text of pack (dynUnpackValue).
		 // The result may be a thunk; gen1 puts a `force` after it.
		 {
			long long r = dynUnpackValue(sp, sp);
			sp->n = r;
			top.n = r;
			pc += 2;
			break;
		 }
