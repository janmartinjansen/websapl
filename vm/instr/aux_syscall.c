// vm/instr/aux_syscall.c: _AUX: syscalls (files, input, errors)
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ aux SysCall
		 {
			long syscall_id = pc[2];
			// Every string argument checked first (18 October 2026): until then
			// a syscall read a number or a list as a string (nonsense or a
			// crash); now a catchable runtime error, as with strlen/strat.
			if (syscall_id == 0) { // read_file
				checkArray(sp, "readFile");
				Cell* file_cell = getp(sp);
				char* path = (char*)(file_cell + 2);
				FILE* f = fopen(path, "rb");
				if (!f) {
					sp->n = createString(sp, "");
				} else {
					fseek(f, 0, SEEK_END);
					long size = ftell(f);
					fseek(f, 0, SEEK_SET);
					char* buf = (char*)malloc(size + 1);
					if (buf) {
						size_t read_bytes = fread(buf, 1, size, f);
						buf[read_bytes] = '\0';
						// With the real length, not strlen: a binary file
						// (e.g. a .jvb) may contain null bytes (9 October 2026).
						sp->n = createStringN(sp, buf, read_bytes);
						free(buf);
					} else {
						sp->n = createString(sp, "");
					}
					fclose(f);
				}
				top.n = sp->n;
				pc += 3;
			} else if (syscall_id == 1) { // write_file
				checkArray(sp, "writeFile");
				checkArray(sp - 1, "writeFile");
				Cell* path_cell = getp(sp);
				Cell* content_cell = getp(sp - 1);
				char* path = (char*)(path_cell + 2);
				char* content = (char*)(content_cell + 2);
				// The real length of the string (cell 1), not strlen: so
				// a binary file with null bytes can be written (9 October
				// 2026). Only for a string with element size 1; otherwise
				// as before up to the first null.
				size_t contentLen = (content_cell->admin.type == STR && content_cell->admin.aux == 1)
					? (size_t)content_cell[1].n : strlen(content);
				FILE* f = fopen(path, "wb");
				long success = 0;
				if (f) {
					size_t written = fwrite(content, 1, contentLen, f);
					fclose(f);
					success = 1;
				}
				sp--; // pop content
				top.n = sp->n = SL(success); // replace path with success
				pc += 3;
			} else if (syscall_id == 2) { // read_line
				if (g_pauseOnReadLine && !g_feedReady) {
					// Pause: pc is still at this syscall, which runs again on
					// resume and then takes the line.
					vmPause.active = 1;
					vmPause.pc = pc;
					vmPause.sp = sp;
					vmPause.csp = csp;
					vmPause.hv = hv;
					vmPause.mark = mark;
					vmPause.topn = top.n;
					fflush(stdout);
					return;
				}
				char buf[4096];
				const char* line = "";
				if (g_pauseOnReadLine) {
					g_feedReady = 0;
					line = g_feedBuf;
				} else if (fgets(buf, sizeof(buf), stdin)) {
					int len = strlen(buf);
					while (len > 0 && (buf[len - 1] == '\n' || buf[len - 1] == '\r')) {
						buf[--len] = '\0';
					}
					line = buf;
				}
				sp++;
				sp->n = SL(0);  // no old pointer for the GC
				sp->n = createString(sp, line);
				top.n = sp->n;
				pc += 3;
			} else if (syscall_id == 3) { // print_string
				checkArray(sp, "printString");
				Cell* str_cell = getp(sp);
				char* str = (char*)(str_cell + 2);
				printf("%s", str);
				fflush(stdout);
				sp->n = SL(0); // replace string argument with dummy return value 0
				top.n = sp->n;
				pc += 3;
			} else if (syscall_id == 4) { // open_file
				checkArray(sp, "openFile");
				checkArray(sp - 1, "openFile");
				Cell* path_cell = getp(sp);
				Cell* mode_cell = getp(sp - 1);
				char* path = (char*)(path_cell + 2);
				char* mode = (char*)(mode_cell + 2);
				long fd = -1;
				for (int i = 0; i < MAX_OPEN_FILES; i++) {
					if (open_files[i] == NULL) {
						FILE* f = fopen(path, mode);
						if (f) {
							open_files[i] = f;
							fd = i;
						}
						break;
					}
				}
				sp--; // pop mode
				sp->n = SL(fd); // replace path with fd
				top.n = sp->n;
				pc += 3;
			} else if (syscall_id == 5) { // close_file
				long fd = SR(sp->n);
				long success = 0;
				if (fd >= 0 && fd < MAX_OPEN_FILES && open_files[fd] != NULL) {
					fclose(open_files[fd]);
					open_files[fd] = NULL;
					success = 1;
				}
				sp->n = SL(success);
				top.n = sp->n;
				pc += 3;
			} else if (syscall_id == 6) { // read_char
				long fd = SR(sp->n);
				long result = -1;
				if (fd >= 0 && fd < MAX_OPEN_FILES && open_files[fd] != NULL) {
					int c = fgetc(open_files[fd]);
					if (c != EOF) {
						result = c;
					}
				}
				sp->n = SL(result);
				top.n = sp->n;
				pc += 3;
			} else if (syscall_id == 7) { // write_char
				long fd = SR(sp->n);
				long char_val = SR((sp - 1)->n);
				long success = 0;
				if (fd >= 0 && fd < MAX_OPEN_FILES && open_files[fd] != NULL) {
					int res = fputc(char_val, open_files[fd]);
					if (res != EOF) {
						success = 1;
					}
				}
				sp--; // pop char_val
				sp->n = SL(success); // replace fd with success
				top.n = sp->n;
				pc += 3;
			} else if (syscall_id == 8) { // error: the message is on top
				// With a catch-all handler (catch_nr 0) the message goes as
				// payload to that handler, as with GoJMP. Without one it stays
				// what `syscall 3; stop` always did: show and stop.
				int h = -1;
				if (VM_CAN_CATCH) h = vmCatchAllFrame();
				if (h > 0) {
					Cell payload_cell = *sp;
					sp = hstack[h].sp;
					csp = hstack[h].csp;
					hv = hstack[h].hv;
					mark = hstack[h].mark;
					hsp = h - 1;
					*(++sp) = payload_cell;
					top.n = payload_cell.n;
					pc = hstack[h].pc_handler;
				} else {
					if (g_vmQuiet) {
						fflush(stdout);
						if ((sp->n & 3) == 1 && getp(sp)->admin.type == STR) fprintf(stderr, "%s", (char*)(getp(sp) + 2));
						else if ((sp->n & 3) == 0) fprintf(stderr, "%lld\n", SR(sp->n));
						else fprintf(stderr, "runtime error\n");
						fflush(stderr);
						g_vmExitCode = 1;
						return;
					}
					// a message that is not a string: the value itself
					if ((sp->n & 3) == 1 && getp(sp)->admin.type == STR) printf("%s", (char*)(getp(sp) + 2));
					else printvalue(*sp, 1);
					fflush(stdout);
					printf("stop\n");
					return;
				}
			} else if (syscall_id == 9) { // clock: sysClock k (vmClock in loop_support.h)
				sp->n = SL(vmClock(SR(sp->n)));
				top.n = sp->n;
				pc += 3;
			} else if (syscall_id == 10) { // sysArg idx: -1 -> argc, 0..argc-1 -> argv[idx], else ""
				long long idx = SR(sp->n);
				if (idx < 0) {
					sp->n = SL(g_progArgc);
				} else if (idx < g_progArgc && g_progArgv != NULL) {
					sp->n = createString(sp, g_progArgv[idx]);
				} else {
					sp->n = createString(sp, "");
				}
				top.n = sp->n;
				pc += 3;
			} else {
				printf("unknown syscall id %ld\n", syscall_id);
				pc += 3;
			}
			break;
		 }
