// vm/instr/aux_meta.c: _AUX: jmptable, meta, apply, applyDynamic and lookup
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ aux JMPTable
			pc += pc[(SR(top.n)) + 3];
			top.n = (--sp)->n;
			break;

//@ aux GetMeta
			switch(pc[2]) {  // {Type,NrArgs,Aux,Size};
				case Type:
					top.n = sp->n = SL(PCell(SR(top.n))->admin.type);
					pc += 3;
					break;
				case NrArgs:
					top.n = sp->n = SL(PCell(SR(top.n))->admin.nrargs);
					pc += 3;
					break;
				case Aux:
					top.n = sp->n = SL(PCell(SR(top.n))->admin.aux);
					pc += 3;
					break;
				case Size:
					top.n = sp->n = SL(PCell(SR(top.n))->admin.size);
					pc += 3;
					break;
				case TypeId:
					top.n = sp->n = SL(PCell(SR(top.n))->admin.type_id);
					pc += 3;
					break;
			}
			break;

//@ aux SetMeta
			switch(pc[2]) {  // {Type,NrArgs,Aux,Size,TypeId};
				case Type:
					(PCell(SR(top.n))->admin.type) = pc[3];
					break;
				case NrArgs:
					(PCell(SR(top.n))->admin.nrargs) = pc[3];
					break;
				case Aux:
					 (PCell(SR(top.n))->admin.aux) = pc[3];
					break;
				case Size:
					(PCell(SR(top.n))->admin.size) = pc[3];
					break;
				case TypeId:
					(PCell(SR(top.n))->admin.type_id) = pc[3];
					break;
			}
			pc += 4;
			break;

//@ aux Apply
			f.n = SR(top.n);
			sp--;
			VM_STACK_CHECK
			(++csp)->n = (uintptr_t)(pc + 2);
			(++csp)->p = hv;
			hv = mark  = sp;
			pc = (CodeWord*)(program + f.func.offset);
			break;

//@ aux ApplyDynamic
		 // Not a function (18 October 2026): without arguments the value itself
		 // (applyDynamic (lookup "Nil") Nil is Nil), with arguments a
		 // catchable fault. Until then the stack was left without a result.
		 {
			Cell args_cell = *sp;
			Cell func_cell = *(sp - 1);
			sp -= 2;

			int num_new_args = 0;
			Cell current_list = args_cell;
			while (isptr(&current_list)) {
				PCell p = getp(&current_list);
				if (p->admin.type == CONSTR && p->admin.aux == 1) { // Cons x xs
					Cell head = *(p + 2);
					Cell tail = *(p + 1);
					(++sp)->n = head.n;
					num_new_args++;
					current_list = tail;
				} else {
					break;
				}
			}
			// Verified empirically against a static call: sub 10 3 compiled
			// normally gives 7, but applyDynamic(lookup "sub")(Cons 10 (Cons 3
			// Nil)) without this reversal gives -7 (3-10) - the walk above
			// pushes list elements in forward (source) order, but the callee's
			// Load 0/1 expect the first source arg on top (last pushed), same
			// as a compiled call. Reverse the just-pushed window to match.
			for (int ri = 0; ri < num_new_args / 2; ri++) {
				Cell rtmp = *(sp - ri);
				*(sp - ri) = *(sp - num_new_args + 1 + ri);
				*(sp - num_new_args + 1 + ri) = rtmp;
			}
			if (isptr(&func_cell)) {
				PCell fp = getp(&func_cell);
				if (fp->admin.type == CURRIED || fp->admin.type == CLOSURE) {
					int num_bound = fp->admin.size - 2;
					Cell func_ptr;
					func_ptr.n = SR((fp + fp->admin.size - 1)->n);

					// The bound arguments on top of the new ones, as eval unpacks a
					// CURRIED (getElems): the element just before the
					// function is the first source argument and comes on top.
					// Until 23 October 2026 they came below, and then
					// applyDynamic (f 1 2) [3] got the arguments 3 1 2 (also for a
					// constructor: P 1 2 with 3 became P 3 1 2).
					for (int i = 0; i < num_bound; i++) {
						(++sp)->n = (fp + 1 + i)->n;
					}

					Cell f_code;
					f_code.n = func_ptr.n;
					int total_args = num_bound + num_new_args;
					int req_args = f_code.func.nrargs;

					if (f_code.func.offset == -1 || fp->admin.type_id > 4) {
						unsigned short tid = fp->admin.type_id;
						unsigned short aux = fp->admin.aux;
						top.n = createCElems(sp, total_args, CONSTR, tid, aux);
						sp -= (total_args - 1);
						sp->n = top.n;
					} else if (total_args >= req_args) {
						VM_STACK_CHECK
						(++csp)->n = (uintptr_t)(pc + 2);
						(++csp)->p = hv;
						hv = mark = sp;
						pc = (CodeWord*)(program + f_code.func.offset);
						break;
					} else {
						(++sp)->n = SL(func_ptr.n);
						top.n = createElems(sp, total_args + 1, 7);
						sp -= total_args;
						sp->n = top.n;
						top.n = sp->n;
					}
				} else if (fp->admin.type == FUNCTION) {
					Cell f_code = *(fp + 1);
					int req_args = f_code.func.nrargs;
					if (num_new_args >= req_args) {
						VM_STACK_CHECK
						(++csp)->n = (uintptr_t)(pc + 2);
						(++csp)->p = hv;
						hv = mark = sp - num_new_args;
						pc = (CodeWord*)(program + f_code.func.offset);
						break;
					} else {
						(++sp)->n = fp->n;
						top.n = createElems(sp, num_new_args + 1, 7);
						sp -= num_new_args;
						sp->n = top.n;
						top.n = sp->n;
					}
				} else if (num_new_args == 0) { top = *(++sp) = func_cell; }
				else applyDynamicError(func_cell.n);
			} else if (num_new_args == 0) { top = *(++sp) = func_cell; }
			else applyDynamicError(func_cell.n);
			pc += 2;
			break;
		 }

//@ aux Lookup
		 {
			Cell arg = *sp;
			if (isBytesLookup(&arg, "@install:", 9)) {
				long off = installBytes(program, dispatch_table, &arg);
				Cell fc;
				fc.func.nrargs = 0;
				fc.func.offset = (unsigned int)off;
				(++sp)->n = SL(fc.n);
				top.n = createElems(sp, 1, 7);
				sp--;
				getp(&top)->admin.type_id = 4;
				sp->n = top.n;
				pc += 2;
				next;
			}
			char target_name[128];
			extractCString(&arg, target_name, 128, program);
			// lookup "@fn:<address>" (11 October 2026, reflection plan phase B): the
			// function value of the function at that address (the arity from the
			// name table), or 0 if no function starts there. Together with
			// funcAddr and the REPL's Img, lookup can thus be written in Sapl.
			if (strncmp(target_name, "@fn:", 4) == 0) {
				long addr = atol(target_name + 4);
				FunctionDescriptor* fd = getFunctionByLabelIdx((int)addr);
				if (!fd || fd->label_idx != addr) { sp->n = SL(0); top.n = sp->n; pc += 2; next; }
				Cell fc;
				fc.func.nrargs = fd->arity;
				fc.func.offset = (unsigned int)addr;
				(++sp)->n = SL(fc.n);
				top.n = createElems(sp, 1, 7);
				sp--;
				getp(&top)->admin.type_id = 4;
				sp->n = top.n;
				pc += 2;
				next;
			}
			if (strncmp(target_name, "@meta:", 6) == 0) {
				(++sp)->n = SL(0);  // no old pointer for the GC
				sp->n = lookupMeta(sp, target_name);
				top.n = sp->n;
				*(sp - 1) = *sp;
				sp--;
				pc += 2;
				next;
			}
			if (strcmp(target_name, "@workdir") == 0) {
				(++sp)->n = SL(0);  // no old pointer for the GC
				rsMakeWorkDir();   // only on first use
				sp->n = createString(sp, g_workDir.c_str());
				top.n = sp->n;
				*(sp - 1) = *sp;
				sp--;
				pc += 2;
				next;
			}

				int found_func = -1;
				for (int i = 0; i < num_functions; i++) {
					if (strcmp(function_table[i].name, target_name) == 0) {
						found_func = i;
						break;
					}
				}

				if (found_func >= 0) {
					int lbl_idx = function_table[found_func].label_idx;
					int arity = function_table[found_func].arity;
					// function_table[i].label_idx is already resolved to a real
				// instruction offset by the loader's post-pass (parser.cpp,
				// "for k < num_functions: label_idx = labels[label_idx]"),
				// which runs unconditionally for every metadata function
				// entry - so it must be used directly, not re-indexed
				// through global_labels (that re-applies a resolution that
				// already happened, landing on whatever label number the
				// now-resolved offset happens to equal - e.g. offset 15
				// misread as "label 15", which is unset and reads back as 0,
				// jumping to the very start of the program instead of the
				// function; this is what caused applyDynamic(lookup "add")
				// to loop forever, repeatedly calling start from scratch).
				long inst_offset = lbl_idx;

					Cell fc;
					fc.func.nrargs = arity;
					fc.func.offset = (unsigned int)inst_offset;

					(++sp)->n = SL(fc.n);
					top.n = createElems(sp, 1, 7);
					sp--;
					PCell p = getp(&top);
					p->admin.type_id = 4;
					sp->n = top.n;
				} else {
					bool found_constr = false;
					unsigned short tid = 0, aux = 0, arity = 0;

					// type_table is indexed by the type's own type_id (set from
					// the ".metadata" block's "type <tid> ..." line), which is not
					// necessarily dense from 0 - num_types is just a count, not a
					// bound on valid indices. Scan the full table (bounded like
					// getTypeNameById/getConstrNameById) and skip unused slots,
					// rather than looping i < num_types (which, e.g., only ever
					// checked type_table[0] for a program with a single type
					// stored at type_table[1], silently failing every
					// constructor lookup).
					for (int i = 1; i < MAX_TYPES; i++) {
						if (!type_table[i].type_name) continue;
						for (int j = 0; j < type_table[i].num_constructors; j++) {
							if (strcmp(type_table[i].constructors[j].constr_name, target_name) == 0) {
								tid = type_table[i].type_id;
								aux = type_table[i].constructors[j].constr_id;
								arity = type_table[i].constructors[j].arity;
								found_constr = true;
								break;
							}
						}
						if (found_constr) break;
					}
					// A redefined type (the loader of the REPL in Sapl, 8
					// October 2026) has a new version with the same name
					// and a higher type id: then the newest version that has the
					// constructor.
					if (found_constr) {
						const char* tname = type_table[tid].type_name;
						for (int i = tid + 1; i < MAX_TYPES; i++) {
							if (!type_table[i].type_name || strcmp(type_table[i].type_name, tname) != 0) continue;
							for (int j = 0; j < type_table[i].num_constructors; j++) {
								if (strcmp(type_table[i].constructors[j].constr_name, target_name) == 0) {
									tid = type_table[i].type_id;
									aux = type_table[i].constructors[j].constr_id;
									arity = type_table[i].constructors[j].arity;
								}
							}
						}
					}

					if (found_constr) {
						if (arity == 0) {
							sp->n = createCElems(sp, 0, CONSTR, tid, aux);
						} else {
							Cell fc;
							fc.func.nrargs = arity;
							fc.func.offset = -1;

							(++sp)->n = SL(fc.n);
							top.n = createElems(sp, 1, 7);
							sp--;
							PCell p = getp(&top);
							p->admin.type_id = tid;
							p->admin.aux = aux;
							sp->n = top.n;
						}
					} else {
						sp->n = SL(0);
					}
				}
			top.n = sp->n;
			pc += 2;
			break;
		 }
