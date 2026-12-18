// vm/instr/aux_marray.c: _AUX: mutable arrays of values (3 November 2026)
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).
//
// For the Haskell runtime (IORef, IOArray, MVar; docs/2026-11-03_microhs_op_jmvm_plan.md).
// A RECORD object with n fields: eval sees it as a value, the GC walks
// the fields (everything except STR), and because the GC is an ordinary copying pass
// (no generations) writing in place is safe. A field may be a thunk;
// gen1 puts a `force` after `marrread`. In Sapl:
//   newMArray n x, readMArray a i, writeMArray a i x (returns a), sizeMArray a
// The arguments are on the stack in that order, the last on top.

//@ aux MArrNew
		 {
			long n = SR((sp - 1)->n);
			if (n < 0) vmFault("newMArray: negative length %ld", n);
			if (cur > end - n - 1) gcollect(sp, n + 1);
			Cell x = *sp;              // after a possible GC (sp is updated)
			Cell* res = cur;
			res->n = 0;
			res->admin.size = n + 1;
			res->admin.type = RECORD;
			for (long i = 1; i <= n; i++) res[i] = x;
			cur += n + 1;
			sp--;
			sp->n = setp(res);
			top.n = sp->n;
			pc += 2;
			break;
		 }

//@ aux MArrRead
		 {
			PCell p = getp(sp - 1);
			long i = SR(sp->n);
			if (i < 0 || i >= (long)p->admin.size - 1) vmFault("readMArray: index %ld outside 0..%ld", i, (long)p->admin.size - 2);
			sp--;
			*sp = p[i + 1];
			top.n = sp->n;
			pc += 2;
			break;
		 }

//@ aux MArrWrite
		 {
			PCell p = getp(sp - 2);
			long i = SR((sp - 1)->n);
			if (i < 0 || i >= (long)p->admin.size - 1) vmFault("writeMArray: index %ld outside 0..%ld", i, (long)p->admin.size - 2);
			p[i + 1] = *sp;
			sp -= 2;
			top.n = sp->n;
			pc += 2;
			break;
		 }

//@ aux MArrSize
		 {
			PCell p = getp(sp);
			sp->n = SL((long)p->admin.size - 1);
			top.n = sp->n;
			pc += 2;
			break;
		 }
