inline void printvalue(Cell v, int nl) {
	if ( isnp(v) && (PCell(SR(v.n)) < heap || PCell(SR(v.n)) >= heap + heapsize)) {
		printf("\nmem-error %ld\n",PCell(SR(v.n))  - heap);
		}
	int type = isnp(v);
	if ((v.n & 3) == 3) {  // char (tag 11)
		long long code = SR(v.n);
		if (code == 39 || code == 92) printf("'\\%c'", (int)code);
		else if (code >= 32 && code < 127) printf("'%c'", (int)code);
		else if (code == 10) printf("'\\n'");
		else if (code == 9) printf("'\\t'");
		else printf("chr %lld", code);
		printf(nl ? "\n" : " ");
	}
	else if (isflt(&v)) {
		float f = getflt(&v);
		if (nl) printf("%g\n", f);
		else printf(" %g ", f);
	}
	else if (type == 0) {
			  if (nl) printf("%lld\n",SR(v.n));
		  else printf(" %lld ",SR(v.n));
	}

	else {
	Cell* c,f;
	c = getnp(v);
	type = c->admin.type;
	switch(type) {
		case FUNCTION:
          f.n = SR(v.n);
          printf("%s ",parser.getNameForLabel(f.func.offset));
          if (nl) printf("\n");
		  break;
		case BOXED:
		  c = getnp(v);
		  printf("box1_%ld: ",c-heap);
		  printvalue(c[1],nl);
		  break;
		case RECORD:
			printf("(record: ");
			for(int i=c->admin.size-1;i >=1 ;i--)
              printvalue(c[i],0);
            if (nl) printf(")\n");
            else printf(")");
            break;
		case STR:
			c = getnp(v);
			printf("(string: %s",(char*)(c+2));
            if (nl) printf(")\n");
            else printf(")");
            break;
		case CONSTR:
			c = getnp(v);
			if (c->admin.size == 1)
			 printf(" constr_%d",c->admin.aux);
			else printf("(constr_%d: ",c->admin.aux);
			for(int i=c->admin.size-1;i >= 1;i--)
              printvalue(c[i],0);
            if (c->admin.size > 1) printf(")");
            if (nl) printf("\n");
            break;
		case CLOSURE:
			c = getnp(v);
			if (c->admin.type == BOXED) {
		  		printf("box2_%ld: ",c-heap);
		  		printvalue(c[1],nl);
			}
			else {
				printf("[");
				for(int i=c->admin.size - 1;i > 0 ;i--)
				   printvalue( c[i],0);
				printf("]");
				if (nl) printf("\n");
            }
            break;
		case CURRIED:
			c = getnp(v);
			if (c->admin.type == BOXED) {
		  		printf("box2_%ld: ",c-heap);
		  		printvalue(c[1],nl);
			}
			else {
				//printf("[_%ld:",c-heap);
				printf("[");
				for(int i=c->admin.size - 1;i > 0 ;i--)
				   printvalue( c[i],0);
				printf("]");
				if (nl) printf("\n");
            }
            break;
	    }
	}
}

inline void printstack(const char* instr,Cell *start, Cell * end) {
   printf("%s size = %ld_______________________________________________________________________\n",instr,end-stack+1);
   for (Cell* i=start; i <= end ; i++) printvalue(*i,1);
   printf("-------------------------------------------------------------------------\n");
   }

inline void dodebug(long v, Cell* stack, Cell* sp, CodeWord* program) {
	switch(v) {
		case 0:
			printstack("debug",stack,sp);
			break;
		// A failed pattern match (30 November 2026): catchable, like `error`,
		// by a catch-all `try` (the REPL and the notebook have one, so a
		// missing case no longer ends the session); without one vmFault
		// returns and it stops as before.
		case 1:
			vmFault("nomatch for this case");
			printf("nomatch for this case\n");
			exit(0);
			break;
		case 2: {
			// nomatch with the enclosing function's name, pushed as a string
			// literal (by NoMatch codegen) just before this instruction - see
			// newparser/stage5_codegen.ama and sapl_compiler/stage5_codegen.cfp.
			char fname[256];
			extractCString(sp, fname, sizeof(fname), program);
			vmFault("nomatch for this case in function '%s'", fname);
			printf("nomatch for this case in function '%s'\n", fname);
			exit(0);
			break;
		}
		default:
		    printstack("debug",sp-v+2,sp);
		    break;
	}
}
