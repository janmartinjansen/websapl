// vm/instr/aux_constr.c: _AUX: getField and makeConstr
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ aux GetField
		 {
			long idx = SR(sp->n); // 0-indexed field
			Cell obj_cell = *(sp - 1);
			if (isptr(&obj_cell)) {
				PCell p = getp(&obj_cell);
				sp--; // pop idx
				if (p->admin.type == CONSTR) {
					// Constructor fields are stored back-to-front (generate's
					// (App (Constr...)) reverses args before CCreatet, same as
					// every other Constr-field consumer - see update()'s
					// admin.size-i-1 and getElems's top-relative Var indices).
					// idx counts from the front (source order), so mirror it.
					sp->n = (p + p->admin.size - 1 - idx)->n;
					top.n = sp->n;
				} else if (p->admin.type == CURRIED || p->admin.type == CLOSURE || p->admin.type == FUNCTION) {
					// A curried closure stores its bound arguments in cells
					// 1..n (the packed function descriptor is always the last
					// cell), and idx counts those cells from the front. NB (11
					// October 2026): gen1 builds a partial application
					// (`create k 7`) with the arguments pushed in REVERSE source
					// order, so idx 0 is the LAST bound argument
					// (`getField (three 10 20) 0` is 20); for CONSTR idx 0 is
					// the first field (source order). fieldIsValue uses the
					// same numbering. The
					// underlying (unapplied) function itself is not a "field"
					// in this sense - that's funcName/funcArity/funcRemaining's
					// job, not GetField's, so it stays out of range here.
					int num_bound = (p->admin.type == FUNCTION) ? 0 : (p->admin.size - 2);
					if (idx < 0 || idx >= num_bound) {
						vmFault("GetField index %ld out of range for closure with %d bound arg(s)", idx, num_bound);
						printf("GetField index %ld out of range for closure with %d bound arg(s)\n", idx, num_bound);
						exit(1);
					}
					sp->n = (p + 1 + idx)->n;
					top.n = sp->n;
				} else {
					vmFault("GetField called on unsupported heap type %d", p->admin.type);
					printf("GetField called on unsupported heap type %d!\n", p->admin.type);
					exit(1);
				}
			} else {
				vmFault("GetField called on non-pointer");
				printf("GetField called on non-pointer!\n");
				exit(1);
			}
			pc += 2;
			break;
		 }

//@ aux SetField
		 {
			Cell obj_cell = *(sp - 2);
			long idx = SR((sp - 1)->n); // 0-indexed field
			if (isptr(&obj_cell)) {
				PCell p = getp(&obj_cell);
				if (p->admin.type == CONSTR) {
					long nf = (long)p->admin.size - 1;
					if (idx < 0 || idx >= nf) {
						vmFault("SetField: index %ld outside 0..%ld", idx, nf - 1);
						printf("SetField: index %ld outside 0..%ld\n", idx, nf - 1);
						exit(1);
					}
					(p + p->admin.size - 1 - idx)->n = sp->n;
					sp -= 2;
					top.n = sp->n;
				} else {
					vmFault("SetField called on unsupported heap type %d", p->admin.type);
					printf("SetField called on unsupported heap type %d!\n", p->admin.type);
					exit(1);
				}
			} else {
				vmFault("SetField called on non-pointer");
				printf("SetField called on non-pointer!\n");
				exit(1);
			}
			pc += 2;
			break;
		 }

//@ aux MakeConstr
		 {
			// Stack: [field_0, field_1, ..., field_N-1, N, type_id, constr_aux]
			long constr_aux = SR(sp->n);
			long type_id = SR((sp - 1)->n);
			long n_fields = SR((sp - 2)->n);
			sp -= 3; // sp points to top field
			// createCElems copies the n_fields window straight into heap slots
			// in stack order (deepest -> slot 0), but every other CONSTR-
			// building path (CCreatet's reversed-push codegen, and
			// ApplyDynamic's explicit reversal loop a few dozen lines up in
			// this same switch) stores fields back-to-front, matching
			// GetField's `size-1-idx` formula. MakeConstrE's codegen (see
			// parser.ama, "generate (App (MakeConstrE:as))") pushes fields in
			// plain source order with no such reversal, so without this loop
			// GetField - and ordinary compiled `case` pattern matches, which
			// rely on the same back-to-front layout - read the wrong field on
			// a makeConstr-built node. Empirically confirmed broken before
			// this fix (2026-08-05): getField and case both returned garbage
			// for `makeConstr 420 Nil 2 tid aux` (dynamic Cons 420 Nil).
			for (long ri = 0; ri < n_fields / 2; ri++) {
				Cell rtmp = *(sp - ri);
				*(sp - ri) = *(sp - n_fields + 1 + ri);
				*(sp - n_fields + 1 + ri) = rtmp;
			}
			top.n = createCElems(sp, n_fields, CONSTR, type_id, constr_aux);
			sp -= n_fields - 1;
			sp->n = top.n;
			pc += 2;
			break;
		 }
