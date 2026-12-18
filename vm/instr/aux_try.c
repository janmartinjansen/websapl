// vm/instr/aux_try.c: _AUX: try/throw
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ aux SetJMP
			hsp++;
			if (hsp >= 100) { hsp--; vmFault("handler stack overflow"); printf("handler stack overflow!\n"); exit(1); }
			hstack[hsp].catch_nr = pc[2];
			hstack[hsp].pc_handler = (CodeWord*)(pc + pc[3]);
			hstack[hsp].sp = sp;
			hstack[hsp].csp = csp;
			hstack[hsp].hv = hv;
			hstack[hsp].mark = mark;
			pc += 4;
			break;

//@ aux PopJMP
			if (hsp > 0) hsp--;
			pc += 2;
			break;

//@ aux GoJMP
		 {
			Cell payload_cell = *sp;
			long throw_nr = (sp-1)->n;
			int found = -1;
			for (int h = hsp; h > 0; h--) {
				if (hstack[h].catch_nr == SR(throw_nr) || hstack[h].catch_nr == 0) {
					found = h;
					break;
				}
			}
			if (found < 0) {
				printf("Unhandled exception! catch_nr = %ld\n", SR(throw_nr));
				exit(1);
			}
			sp = hstack[found].sp;
			csp = hstack[found].csp;
			hv = hstack[found].hv;
			mark = hstack[found].mark;
			hsp = found - 1;
			// Only the payload is delivered to the handler - catch_nr is a
			// SetJMP-time routing value (which try-block catches this throw),
			// not a runtime argument. A brief regression (24c3c1e, 3 aug 2026)
			// pushed throw_nr here too, which silently fed the catch number
			// into a handler's next curried parameter instead of the payload
			// for any handler with exactly one remaining parameter - see
			// docs/sapl_programmeer_regels.md's try/catch section.
			*(++sp) = payload_cell;
			top.n = payload_cell.n;
			pc = hstack[found].pc_handler;
			break;
		 }
