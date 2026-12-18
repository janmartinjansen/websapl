// vm/instr/stack_misc.c: print and stack operations
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ print
     f.n = getval(sp);
     switch(pc[1]) {
        case 0:  printf("%lld ",f.n); break;
        case 1:  printf("%g ", getflt(sp)); break;
        case 2:  printf("%c",char(f.n % 256)); break;
       case 3: {
            Cell* c = getp(sp);
	        char* pf = (char*)(c+2);
            printf("%s ",pf);
        }
        break;
       case 4:  printf("res: ");printvalue(*sp,1); break;
       case 5:  printvalue(*sp,1); break;
       case 6:  g_vmExitCode = ((sp->n & 3) == 0) ? (int)SR(sp->n) : 0; break;
     }
     fflush(stdout);
     sp--;
     top.n = sp->n;
     pc += 2;
     next;

//@ inc
     pc++;
     top.n = sp->n = __builtin_expect(sp->n & 2, 0) ? fltAddLit(sp->n, 1) : sp->n + INCDECVAL;
     next;

//@ dec
     pc++;
     top.n = sp->n = __builtin_expect(sp->n & 2, 0) ? fltAddLit(sp->n, -1) : sp->n - INCDECVAL;
     next;

//@ swap
     pc++;
     top.n = (sp-1)->n;
     *(sp-1) = *sp;
     sp->n = top.n;
     next;

//@ dup
     pc++;
     (++sp)->n = top.n;
     next;

//@ updsp
     sp += pc[1];
     top.n = sp->n;
     hv = mark = sp;
     pc += 2;
     next;
