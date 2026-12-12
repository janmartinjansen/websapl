// vm/instr/float.c: floats
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ floatop
	switch(pc[1]) {
         case Sin: opfloat(sp,sin); pc += 2; break;
         case Cos: opfloat(sp,cos); pc += 2; break;
         case Tan: opfloat(sp,tan); pc += 2; break;
         case ASin: opfloat(sp,asin); pc += 2; break;
         case ACos: opfloat(sp,acos); pc += 2; break;
         case ATan: opfloat(sp,atan); pc += 2; break;
         case Log: opfloat(sp,log); pc += 2; break;
         case Log10: opfloat(sp,log10); pc += 2; break;
         case Exp: opfloat(sp,exp); pc += 2; break;
         case Sqrt: opfloat(sp,sqrt); pc += 2; break;
         case Floor: opfloat(sp,floor); pc += 2; break;
         case Ceil: opfloat(sp,ceil); pc += 2; break;
         case Round: opfloat(sp,round); pc += 2; break;
         case AbsF: opfloat(sp,fabs); pc += 2; break;
         case PushF: {
             union { float f; uint32_t u; } conv;
             conv.u = (uint32_t)pc[2];
             top.n = (++sp)->n = (((long long)conv.u) << SD) | 2;
             pc += 3;
             break;
         }
         case IToF: {
             long long intval = getval(sp);
             sp->n = setflt((float)intval);
             top = *sp;
             pc += 2;
             break;
         }
         case FToI: {
             float fval = numflt(sp);
             sp->n = SL((long long)fval);
             top = *sp;
             pc += 2;
             break;
         }
         case AToF: {
             char strbuf[256];
             extractCString(sp, strbuf, sizeof(strbuf), program);
             sp->n = setflt((float)atof(strbuf));
             top = *sp;
             pc += 2;
             break;
         }
         case FToA: {
             float fval = numflt(sp);
             char strbuf[64];
             snprintf(strbuf, sizeof(strbuf), "%g", fval);
             sp->n = createString(sp, strbuf);
             top = *sp;
             pc += 2;
             break;
         }
         case FCmp: {
             float f2 = numflt(sp);
             sp--;
             float f1 = numflt(sp);
             long long res = (f1 < f2) ? -1 : ((f1 > f2) ? 1 : 0);
             sp->n = SL(res);
             top = *sp;
             pc += 2;
             break;
         }
         case FLt: {
             float f2 = numflt(sp);
             sp--;
             float f1 = numflt(sp);
             sp->n = SL(f1 < f2 ? 1 : 0);
             top = *sp;
             pc += 2;
             break;
         }
         case FLe: {
             float f2 = numflt(sp);
             sp--;
             float f1 = numflt(sp);
             sp->n = SL(f1 <= f2 ? 1 : 0);
             top = *sp;
             pc += 2;
             break;
         }
         case FGt: {
             float f2 = numflt(sp);
             sp--;
             float f1 = numflt(sp);
             sp->n = SL(f1 > f2 ? 1 : 0);
             top = *sp;
             pc += 2;
             break;
         }
         case FGe: {
             float f2 = numflt(sp);
             sp--;
             float f1 = numflt(sp);
             sp->n = SL(f1 >= f2 ? 1 : 0);
             top = *sp;
             pc += 2;
             break;
         }
         case FEq: {
             float f2 = numflt(sp);
             sp--;
             float f1 = numflt(sp);
             sp->n = SL(f1 == f2 ? 1 : 0);
             top = *sp;
             pc += 2;
             break;
         }
         case FNEq: {
             float f2 = numflt(sp);
             sp--;
             float f1 = numflt(sp);
             sp->n = SL(f1 != f2 ? 1 : 0);
             top = *sp;
             pc += 2;
             break;
         }
         case Atan2F: {
             float x = numflt(sp);
             sp--;
             float y = numflt(sp);
             sp->n = setflt(atan2f(y, x));
             top = *sp;
             pc += 2;
             break;
         }
         default:
             printf("unknown floatop %ld\n", pc[1]);
             pc += 2;
             break;
    }
    next;
