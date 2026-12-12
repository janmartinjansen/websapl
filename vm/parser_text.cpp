// parser_text.cpp: the reader of the text form .jmvm (the tokenizer, the
// instructions, resolving labels). Split off from parser.cpp on
// 11 October 2026: the VM only reads .jvb (the reader at the bottom of
// parser.cpp); this file is in jmvm2jvb (and the other tools that
// read text) and, as long as WebSapl still runs .jmvm text, in the wasm build.
// A native VM without this file converts a .jmvm without a matching .jvb
// with ./jmvm2jvb (parser_convert.cpp).
#include <cstdint>
#include "simtypes.h"
#include "parser.h"
#include "gen/operands.inc"   // the kinds of operands per instruction
#include "gen/names.inc"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <errno.h>
#include <string>

// From parser.cpp (shared with the VM and the trace).
extern const char* instructionnames[];
extern const int num_instructionnames;

const int STRCREATE_ALIAS = 999;
const int STROP_ALIAS = 998;
const int CCREATET_ALIAS = 997;
// `pushcaf k` (alias `loadg k`): push stack[k], the shared thunk of CAF k
// (`name =: expr`), addressed absolutely. Becomes _AUX PushCaf k. See
// docs/2026-10-03_expliciete_cafs_plan.md.
const int PUSHCAF_ALIAS = 996;
// `setcaf k` (7 October 2026): the prologue puts the thunk of CAF k on top of the
// stack into the CAF table (vm.cpp, cafTab) and pops it; `pushcaf k` reads
// that table afterwards. Becomes _AUX SetCaf k.
const int SETCAF_ALIAS = 993;
// `pop` (7 October 2026): drop the top value. gen1 puts it after the
// left side of `a <#> b`, whose result would otherwise stay (and
// be taken along by a tailcall). Becomes _AUX Pop.
const int POP_ALIAS = 992;
// `ord` (char -> int) and `chr` (int -> char), 5 October 2026: _AUX Ord/Chr.
const int ORD_ALIAS = 995;
const int CHR_ALIAS = 994;
// `funcaddr` (11 October 2026, docs/2026-10-10_reflectie_en_notebook_plan.md
// phase B): the address of the function behind a function value, or -1. Becomes
// _AUX FuncAddr.
const int FUNCADDR_ALIAS = 991;
// `fieldisvalue` (11 October 2026): is field i of a closure or constructor
// already a value (not a suspended application)? Becomes _AUX FieldIsValue.
const int FIELDISVALUE_ALIAS = 990;
// `force` (11 October 2026, docs/2026-10-11_force_plan.md): like `eval`, but
// a partial application is never applied. First _AUX Force, since
// the same day a main instruction of its own, FORCE (after _AUX in the enum).
const int FORCE_ALIAS = 989;
// `pack`, `packmax`, `unpack` (24 October 2026, vm/dynamics.h): a value
// as text and back. Become _AUX Pack/PackMax/Unpack.
const int PACK_ALIAS = 987;
const int PACKMAX_ALIAS = 986;
const int UNPACK_ALIAS = 985;
// `marrnew`, `marrread`, `marrwrite`, `marrsize` (3 November 2026,
// vm/instr/aux_marray.c): mutable arrays of values. Become _AUX MArr*.
const int MARRNEW_ALIAS = 984;
const int MARRREAD_ALIAS = 983;
const int MARRWRITE_ALIAS = 982;
const int MARRSIZE_ALIAS = 981;
// `strcmp` (14 November 2026, vm/instr/aux_arrays.c): _AUX StrCmp.
const int STRCMP_ALIAS = 980;
// `setfield` (10 December 2026, vm/instr/aux_constr.c): _AUX SetField.
const int SETFIELD_ALIAS = 979;
// `evalap n` (13 October 2026, docs/2026-10-11_force_plan.md, "Vervolg"):
// eval of an unknown function with exactly n arguments of its own. A main
// instruction of its own, EVALAP (52), after FORCE.
const int EVALAP_ALIAS = 988;

const char* tokenres[] = {"=","~=","#=",
                    "(",")","[","]","\\","\n",";",
                    ",","\"","str","char","id","num","float","AnVar","Local","eof"};

const char* oper[25] = {"=","~=",
                  "(",")","[","]","\\","\n",";",
                  ",","\""};

const char delim[8] = {'\n','(',')','[',']',';',',','\"'};

// local headings
void readIden();
void readNum();
int isChar(char);
int skipspace();
inline int isCharNum(char);
inline int isNum(char);
void readDelim();
void readString();
void readChar();

FILE *in;
int indent,previndent,line;
short parseOK;
char stop;
int tokentype;
// Was 256 bytes until 17 sep 2026: readString()/readIden()/readNum() all
// fill this with no bounds check, and preprocess/records.cfp's own
// `checkAllFieldsStrict` error message (325 chars) overflowed it while
// driver.jmvm (which embeds that string once records.cfp got wired into
// websapl's Sapl+ preprocessor) parsed its OWN compiled bytecode back in --
// i.e. the overflow fires on load, before any user .spp content is even
// touched, which is why every .spp preprocess failed identically in the
// browser. Silent on native (LP64: whatever sits past the 256-byte global
// happened not to be touched before being overwritten again), but a real
// AddressSanitizer-confirmed global-buffer-overflow under Emscripten/wasm32
// (`emsymbolizer` pinned it to readString() at the unbounded `tokenstring[t]
// = c; t++` loop). Widened generously (10x+ over the longest known Sapl
// source string literal); readString() also gets an explicit bounds check
// below so an even longer future string literal fails loudly instead of
// repeating this silently on native.
char tokenstring[8192];
char tokenchar;
long long tokenval;
int tokenTooLarge = 0;
float floatval;


void merror(const char *e = "")
{
  printf("parse error: %s at line : %d column %d\n", e, line+1, indent+1);
  //exit(0);
}

inline char getfkar()
{
  char c = getc(in); //printf("-%c-\n",c);
  if (c=='\n'){line++; previndent = indent; indent = 0;}
  else indent++;
  return c;
}

inline void ungetfkar(char c)
{
  ungetc(c,in);
  if (c=='\n') {line--;indent = previndent;}
  else indent--;
}

const char* stringbuf;
int stringpos = 0;

inline char getskar()
{
  indent++; return stringbuf[stringpos++];
}

inline void ungetskar(char r)
{
  --indent;--stringpos;
}

typedef char getCharacter() ;
typedef void ungetCharacter(char);


getCharacter* getkar = getfkar;
ungetCharacter* ungetkar = ungetfkar;

char* copystring(char* s)
{
  char* d = new char[strlen(s)+1];
  strcpy(d,s);
  return d;
}

int openFile(const char *fn)
{
  in = fopen(fn,"rt");
  if (!in) { printf("File doesn't exist: %s\n", fn); fflush(stdout); }
  return (in != 0);
}

int skipspace()
{
  char ch;
  int isblank = 0;
  while ((ch = getkar()) == ' ' || ch == '\t' || ch == '\n') isblank = 1;;
  //if (ch == '-' && getkar() == '-') {while (getkar() != '\n')  ch = '1'; return skipspace();}
  if (ch == '|' && getkar() == '|') {while (getkar() != '\n')  ch = '1'; return skipspace();}
  ungetkar(ch);
  return isblank;
}

int isDelim(char ch)
{
  return ((ch == '(') || (ch == ')') || (ch == '[') || (ch == ']') ||
          (ch == ',') || (ch == ';') || (ch == '\"') || (ch == '\n'));
}

void readDIden()    {
  char c;
  int t=0;
  if ((c = getkar())!= '{')  merror("{ expected");
  tokenstring[t++] = '<';
  tokenstring[t++] = '{';
  while (1) {
    c = getkar();
    if (c=='}'){
      if  ((c = getkar())=='>') {
        tokenstring[t++] = '}';
        tokenstring[t++] = '>';
        tokenstring[t++] = 0;
        tokentype = Iden;
        return;
      }
      else {
        ungetkar(c);
        tokenstring[t++] = '}';
      }
    }
    else {
        tokenstring[t++] = c;
    }
  }
}


void gettoken()
{
  char ch;
  skipspace();
  ch = getkar();
    while (ch == '|')
    {
    if ((ch = getkar()) == '|')
    {
      while ((ch = getkar()) != '\n');
      skipspace();
    }
    else ungetkar(ch);
  }
  if (ch == stop)
    {  //printf("illegal stop: %d and STOP = %d\n",ch,stop);
    tokentype = Eof;
    return;
  }
  else if (ch == '<')
  {
    readIden();
    return;
  }
  else if (ch == '#')
  {
    tokentype = HashSign;
    return;
  }
  else if (ch == '=')
  {
    tokentype = Eq;
    return;
  }
  else if (isChar(ch) || ch == '_' || ch == '.')
  {
    ungetkar(ch);
    readIden();
  }
  else if (isNum(ch))
  {
    ungetkar(ch);
    readNum();
  }
  else if (ch == '\'')
  {
    ungetkar(ch);
    readChar();
  }
  else if (ch == '\"')
  {
    ungetkar(ch);
    readString();
  }
  else if (ch == '\\')
  {
    tokentype = Local;
  }
  else if (ch == '\n')
  {
    if (skipspace()) gettoken();
    else tokentype = NewLine;
  }
  else if (ch == '%')
  {
    readNum();// printf(" AV%d",tokenval);
    tokentype = AnVar;
  }
  else if (isDelim(ch))
  {
    ungetkar(ch);
    readDelim();
  }
  else {parseOK = 0;printf("token %c ",ch);merror("unexpected token");return;}
}

void readDelim()
{
  char c;
  c = getkar();
  switch (c)
  {
    case '(' : tokentype = Lpar;break;
    case ')' : tokentype = Rpar;break;
    case '\n' :tokentype = NewLine;break;
    default: parseOK = 0;merror("unexpected token");
  }
}

void readChar()
{
  char c;
  getkar();
  if ((c = getkar()) == '\\')
  { switch (c=getkar())
    {
      case 'n': c = '\n';break;
      case 't': c = '\t';break;
      case '\\': c = '\\';break;
      case '\"': c = '\"';break;
      case '\'': c = '\'';break;
      default: if (isNum(c)) { // octal representation
        int n = c-'0';
        c = getkar();
        n = 8*n + c-'0';
        c = getkar();
        c = 8*n + c-'0';
      }
    }
  }
  tokenchar = c;
  tokentype = Char;
  c = getkar();
  if (c != '\'') {merror("\' expected");}
}

void readString()
{
   char c;
   getkar();
   int t = 0;
   while ((c = getkar()) != '\"')
   {
     if (c=='\n') {printf("\" expected\n");exit(1);}
     if (t >= (int)sizeof(tokenstring) - 1) {
        printf("string literal exceeds %d bytes at line %d\n", (int)sizeof(tokenstring) - 1, line+1);
        exit(1);
     }
     if (c == '\\')
          switch (c=getkar())
          {
           case 'n': tokenstring[t] = '\n';break;
           case 't': tokenstring[t] = '\t';break;
           case '\\': tokenstring[t] = '\\';break;
           case '\"': tokenstring[t] = '\"';break;
           case '\'': tokenstring[t] = '\'';break;
          }
          else tokenstring[t] = c;
     t++;
   }
   tokenstring[t] = '\0';
   tokentype = String;
}

void writeString(char* str) {
    printf("\"");
    for (int i=0;i < strlen(str);i++) {
         switch (str[i])
          {
           case '\n': printf("\\n");   break;
           case '\t': printf("\\t");   break;
           case '\\': printf("\\\\");  break;
           case '\"': printf("\\\"");  break;
           case '\'': printf("\\\'");  break;
           default: printf("%c",str[i]); break;
          }
    }
    printf("\"");
}

void writeFileString(FILE *f,const char* str) {
    fprintf(f,"\"");
    for (int i=0;i < strlen(str);i++) {
         switch (str[i])
          {
           case '\n': fprintf(f,"\\n");   break;
           case '\t': fprintf(f,"\\t");   break;
           case '\\': fprintf(f,"\\\\");  break;
           case '\"': fprintf(f,"\\\"");  break;
           case '\'': fprintf(f,"\\\'");  break;
           default: fprintf(f,"%c",str[i]); break;
          }
    }
    fprintf(f,"\"");
}

inline int isCharNum(char c)
{
  int i = int(c);
  return (((i >= 48) && (i <= 57)) || ((i >= 65) && (i <= 90)) ||
		  ((i >= 97) && (i <= 122)) || (c == '_') || (c == '.'));
}

int isChar(char c)
{
  int i = int(c);
  return (((i >= 65) && (i <= 90)) || ((i >= 97) && (i <= 122)));
}

int isNum(char c)
{
  int i = int(c);
  return ((i >= 48) && (i <= 57))|| (i =='-') ;
}

int isIdenChar(char c)
{
  int i = int(c);
  return ((c != '(') && (c != '(') && (c != ' ') && (c != '\n') && (c != '\t')) ;
}

void readIden()
{
   char c;
   int t;
   for (t = 0;isCharNum(c = getkar());t++) tokenstring[t] = c;
   ungetkar(c);
   tokenstring[t] = '\0';
   tokentype = Iden;
}

void readNum()
{
   int t = 0;
   char c = getkar();
   tokenstring[t++] = c; // can be '-'
   while (isNum(c = getkar())) tokenstring[t++] = c;
   if (c !='.') {
   		ungetkar(c);
   		tokenstring[t++] = '\0';
        errno = 0;
        tokenval = strtoll(tokenstring, NULL, 10);
        // Too large for 64 bits: an error only when someone uses it as a number
        // (getNum). The strictness in a `func` line is a row of
        // digits per parameter and uses only the text; a function with
        // more than 19 parameters (lifted from Haskell, 3 November 2026) would
        // otherwise give an error here.
        tokenTooLarge = (errno == ERANGE);
   		tokentype = Num;
   	} else {
        tokenstring[t++] = '.';
   		while (isNum(c = getkar())) tokenstring[t++] = c;
   		ungetkar(c);
   		tokenstring[t++] = '\0';
        floatval = atof(tokenstring);
   		tokentype = Float;
   	}
}

int readfile(const char *ffile) {
    getkar = getfkar;
    ungetkar = ungetfkar;
    if (openFile(ffile))
    {
        if (!parser_quiet) printf("Reading file %s\n",ffile);
        fflush(stdout);
        stop = EOF;
        return 1;
    }
    else return 0;
}

void closefile() {
    fclose(in);
}

int getTokenType() {
    return tokentype;
}

// Until 5 October 2026 this returned an `int`: a number in the source larger than
// 32 bits (`push 500000500000`, also in `loadadd`/`return_const`) was silently
// truncated. Now a `long long`, with two loud limits: a JMVM int is 62
// bits (vm.cpp's SL shifts 2 bits for the tag), and it must fit in one
// program word (`long`: 64 bits native, 32 bits on wasm32).
long long getNum() {
    const long long maxInt = (1LL << 61) - 1, minInt = -(1LL << 61);
    if (tokenTooLarge) { printf("integer literal %s too large\n", tokenstring); exit(1); }
    if (tokenval > maxInt || tokenval < minInt) {
        printf("integer literal %lld out of range for a JMVM int (62 bits)\n", tokenval); exit(1);
    }
    if ((long long)(CodeWord)tokenval != tokenval) {
        printf("integer literal %lld does not fit in a %d-bit program word on this platform\n", tokenval, (int)(8 * sizeof(CodeWord))); exit(1);
    }
    return tokenval;
}

int getChar() {
    return tokenchar;
}

char* getString() {
    return copystring(tokenstring);
}

float getFloat() {
    return floatval;
}

char* getIden() {
    return copystring(tokenstring);
}


// parser for jmvm
//void makeInstruction(int type, int& offset, long* program);

	int Parser::getType(const char* name) {
		if (strcmp(name, "strcreate") == 0) return STRCREATE_ALIAS;
		if (strcmp(name, "strop") == 0) return STROP_ALIAS;
		if (strcmp(name, "ccreatet") == 0) return CCREATET_ALIAS;
		if (strcmp(name, "pushcaf") == 0 || strcmp(name, "loadg") == 0) return PUSHCAF_ALIAS;
		if (strcmp(name, "setcaf") == 0) return SETCAF_ALIAS;
		if (strcmp(name, "pop") == 0) return POP_ALIAS;
		if (strcmp(name, "ord") == 0) return ORD_ALIAS;
		if (strcmp(name, "chr") == 0) return CHR_ALIAS;
		if (strcmp(name, "funcaddr") == 0) return FUNCADDR_ALIAS;
		if (strcmp(name, "fieldisvalue") == 0) return FIELDISVALUE_ALIAS;
		if (strcmp(name, "pack") == 0) return PACK_ALIAS;
		if (strcmp(name, "packmax") == 0) return PACKMAX_ALIAS;
		if (strcmp(name, "unpack") == 0) return UNPACK_ALIAS;
		if (strcmp(name, "marrnew") == 0) return MARRNEW_ALIAS;
		if (strcmp(name, "marrread") == 0) return MARRREAD_ALIAS;
		if (strcmp(name, "marrwrite") == 0) return MARRWRITE_ALIAS;
		if (strcmp(name, "marrsize") == 0) return MARRSIZE_ALIAS;
		if (strcmp(name, "strcmp") == 0) return STRCMP_ALIAS;
		if (strcmp(name, "setfield") == 0) return SETFIELD_ALIAS;
		if (strcmp(name, "force") == 0) return FORCE_ALIAS;
		if (strcmp(name, "evalap") == 0) return EVALAP_ALIAS;
		int total_instructions = num_instructionnames;
		for (int k = 0; k < total_instructions; k++) if (strcmp(name, instructionnames[k]) == 0) return k;
		return -1;
	}
																	  
	void Parser::error(const char* m) {
		printf("%s\n",m);
		exit(0);
	}
	
  void Parser::readLabelNames() {
    gettoken();
    labels.clear(); functions.clear(); isfunction.clear();
    while (tokentype == Iden) {
      char* name = getIden(); 
      functions.push_back(getIden());
      labels.push_back(-1);   // per program: otherwise a label without code kept the address from a previous program
      isfunction.push_back((name[0] != 'l' || name[1] != 'b') ? 1 : 0);
      gettoken();
    }
  }

  CodeWord* Parser::readProgramText(const char* filename) {
    // Was 5000 longs: a growing sapl_compiler/parser.cfp already overflows
    // this with no bounds check in the write loop below (heap corruption,
    // not a clean error -- see simtypes.h's MAX_METADATA_FUNCTIONS comment
    // for the sibling bug this came with). Bumped generously.
    // Since 3 November 2026 it grows (doubling, below): MicroHs
    // translated from Haskell is well over 500,000 words.
    programCap = 500000;
    program = new CodeWord[programCap];
    // Metadata belongs to one program. Until 27 September 2026
    // function_table/type_table kept growing over successive loads in one process
    // (the REPL host loads five compilers plus a linked program per line):
    // `lookup` then found an old entry, and the post-pass
    // at the bottom resolved the already resolved label_idx of earlier programs
    // again. Whoever keeps several programs resident keeps the
    // metadata itself (see ResidentProgramH in vm.cpp).
    num_functions = 0;
    num_types = 0;
    for (int t = 0; t < MAX_TYPES; t++) type_table[t].type_name = NULL;
    floatLits.clear();
    int offset = 0;
      readfile(filename);
      int label,ready = 0;
      char* instr;
      int type;
      no_strings = 0;
      readLabelNames();
      global_labels.assign(labels.size(), -1);
      while (!ready) {
        gettoken();
          //printf("token: %s\n",getIden());
        switch (getTokenType()) {
          case Iden:
            instr = getIden(); 
            if (strcmp(instr, ".metadata") == 0 || strcmp(instr, "metadata") == 0) {
                while (getTokenType() != Eof) {
                    gettoken();
                    if (getTokenType() == Eof || strcmp(getIden(), ".endmetadata") == 0 || strcmp(getIden(), "endmetadata") == 0) break;
                    if (strcmp(getIden(), "types") == 0) {
                        gettoken(); num_types = getNum();
                    } else if (strcmp(getIden(), "type") == 0) {
                        gettoken(); int tid = getNum();
                        if (tid < 0 || tid >= MAX_TYPES) error("too many types in the program (MAX_TYPES, simtypes.h)");
                        gettoken(); const char* tname = strdup(getIden());
                        gettoken(); int num_cs = getNum();
                        type_table[tid].type_id = tid;
                        type_table[tid].type_name = tname;
                        type_table[tid].num_constructors = num_cs;
                        type_table[tid].constructors = new ConstrDescriptor[num_cs];
                        for (int c = 0; c < num_cs; c++) {
                            gettoken(); // "constr"
                            gettoken(); int cid = getNum();
                            if (cid < 0 || cid >= num_cs) error("type metadata: constructor number outside the number of constructors of the type");
                            gettoken(); const char* cname = strdup(getIden());
                            gettoken(); int arity = getNum();
                            type_table[tid].constructors[cid].constr_id = cid;
                            type_table[tid].constructors[cid].constr_name = cname;
                            type_table[tid].constructors[cid].arity = arity;
                        }
                    } else if (strcmp(getIden(), "functions") == 0) {
                        gettoken(); // num_funcs
                    } else if (strcmp(getIden(), "func") == 0) {
                        gettoken(); int lbl = getNum();
                        gettoken(); const char* fname = strdup(getIden());
                        gettoken(); int arity = getNum();
                        gettoken();
                        const char* strict_txt = "";
                        if (getTokenType() == Num) {
                            // The text itself, not the number: until
                            // 9 October 2026 "010" became "10" (the leading zero gone, the
                            // digits no longer in the place of their argument).
                            strict_txt = tokenstring;
                        } else if (getTokenType() == Iden) {
                            strict_txt = getIden();
                        }
                        ensureFunctionTable(num_functions + 1);
                        {
                            function_table[num_functions].label_idx = lbl;
                            function_table[num_functions].name = fname;
                            function_table[num_functions].arity = arity;
                            function_table[num_functions].strictness = strdup(strict_txt);
                            num_functions++;
                        }
                    }
                }
                break;
            }
            type = getType(instr); //printf("%s = %d\n",instr,type);
            if (type < 0) printf("unknown instruction: %s\n",instr);
            makeInstruction(type,offset,program);
            // An instruction is at most a few words, except a jmpt
            // (one word per branch): keep plenty for the next one, otherwise
            // double.
            if (offset > programCap - 65536) {
                CodeWord* larger = new CodeWord[2 * programCap];
                memcpy(larger, program, sizeof(CodeWord) * offset);
                delete[] program;
                program = larger;
                programCap *= 2;
            }
            //printf("reading %s\n",instructionnames[type]);
            break;
          case Num: // label
            label = getNum();
            if (debug) printf("label %d at %d\n",label, offset);
            if (label < 0 || label >= (int)labels.size()) error("label outside the list of label names in the header");
            labels[label] = offset;
            global_labels[label] = offset;
            break;
          case Eof:
            //printf("eof reached\n\n");
            ready = 1;
            break;
          default:
            printf("unexpected value: %s\n", getIden());
            
        }
      }
      if (!parser_quiet) printf("%d instr read\n\n", offset);
      progsize = offset+1;
      program[offset] = LAST;
      closefile();
      strings = new const char*[no_strings];
      return genCode(program,progsize);
  }

void Parser::makeInstruction(int type, int& offset, CodeWord* program) {
    long arg0, arg1, arg2;  // program words (was int: a large number was truncated)
    switch(type) {
      case IADD : case ISUB: case IMULT: case IDIV: case IMOD:  
      case INC: case DEC: case DUP: 
      case STOP:  case SWAP:  
      case UPDATE:
      case BOX:  case EVAL: //case APPLY:
            program[offset++] = type;
         return;
      case FDIV:
         // retired (18 October 2026, vm/instructions.tab): do not skip silently
         error("retired instruction (fdiv): floats go through add/sub/mult/div");
         return;
      case JMPT_LV: case LOAD_FORCE: case LOAD_EVAL: case LOAD2:
      case CCREATE_RETURN: case LOAD_TAILCALL: case EVAL_LOCAL:
         // superinstructions (vm/instr/super.c): only makeCode makes them
         error("superinstruction: does not exist in a file, makeCode makes it at load time");
         return;
      case PRINT: case LOAD: case IRETURN : 
      case STORE: case IFEQ: case IFNEQ: case IFLT: case IFLE: case IFCMP:
      case DEBUG: case JMP: case CALL:  
      case UPDSP:
        gettoken();
        if (getTokenType() != Num) error("int expected 1");
        program[offset++] = type;
        program[offset++] = getNum(); 
        return;
      case FLOATOP:
        gettoken();
        if (getTokenType() != Num) error("int expected for floatop");
        {
            int subop = getNum();
            program[offset++] = type;
            program[offset++] = subop;
            if (subop == PushF) {
                gettoken();
                union { float f; uint32_t u; } conv;
                if (getTokenType() == Float) {
                    conv.f = getFloat();
                } else if (getTokenType() == Num) {
                    conv.f = (float)getNum();
                } else {
                    error("float or number expected for floatop PushF");
                }
                floatLits.push_back(std::make_pair(offset, std::string(tokenstring)));
                program[offset++] = conv.u;
            }
        }
        return;
      case BIPUSH:  
        gettoken();
        if (getTokenType() == Num) {
        	program[offset++] = type;
        	program[offset++] = getNum(); 
        } else if (getTokenType() == Float) {
        	program[offset++] = FLOATOP;
            program[offset++] = PushF;
        	union { float f; uint32_t u; } conv; 
        	conv.f = getFloat();
        	floatLits.push_back(std::make_pair(offset, std::string(tokenstring)));
        	program[offset++] = conv.u; 
        } else if (getTokenType() == String) {
            no_strings++;
        	program[offset++] = ARRAY_CREATE_STATIC;
            program[offset++] = 1; // elem_size = 1
        	program[offset++] = CodeWord(getString()); 
        } else if (getTokenType() == Char) {
            // `push 'a'` stays an ordinary int (that is how parser.ama has written
            // char literals for years); a tagged char is `pushc 'a'`.
        	program[offset++] = type;
        	program[offset++] = getChar();
        } else error("int, char, float or string expected");
        return;
      case PUSHC:  // `pushc 97` or `pushc 'a'`
        gettoken();
        if (getTokenType() == Char) arg0 = getChar();
        else if (getTokenType() == Num) arg0 = getNum();
        else error("char or int expected for pushc");
        program[offset++] = PUSHC;
        program[offset++] = arg0;
        return;
      case STRCREATE_ALIAS:
        gettoken();
        if (getTokenType() == String) {
            program[offset++] = ARRAY_CREATE_STATIC;
            program[offset++] = 1; // elem_size = 1
            program[offset++] = CodeWord(getString());
        } else if (getTokenType() == Num) {
            long len = getNum();
            program[offset++] = BIPUSH;
            program[offset++] = len;
            program[offset++] = ARRAY_CREATE_DYNAMIC;
            program[offset++] = 1; // elem_size = 1
        } else {
            error("int or string expected for strcreate");
        }
        return;
      case STROP_ALIAS:
        gettoken();
        if (getTokenType() != Num) error("int expected for strop");
        {
            long op = getNum();
            if (op == 2) { // StrLen -> ARRAY_SIZE
                program[offset++] = ARRAY_SIZE;
            } else if (op == 4) { // StrAt -> ARRAY_GET
                program[offset++] = ARRAY_GET;
            } else if (op == 3) { // Update -> ARRAY_SET
                program[offset++] = ARRAY_SET;
            } else if (op == 6) { // Get -> ARRAY_GET (alias of StrAt)
                program[offset++] = ARRAY_GET;
            } else if (op == 0 || op == 1 || op == 5) {
                // strappend/strslice/strcpy (gen1's predefIndex 0/1/5) ->
                // _AUX ArrAppend/ArrSlice/ArrCopy (vm.cpp). Until 27 September
                // 2026 "Unsupported strop operation" since the switch to
                // packed arrays.
                program[offset++] = _AUX;
                program[offset++] = op == 0 ? ArrAppend : (op == 1 ? ArrSlice : ArrCopy);
            } else {
                error("Unsupported strop operation in this version");
            }
        }
        return;
      case ARRAY_CREATE_STATIC:
        gettoken();
        if (getTokenType() != Num) error("int expected for array_create_static (elem_size)");
        arg0 = getNum();
        gettoken();
        if (getTokenType() != String) error("string expected for array_create_static (initializer)");
        program[offset++] = type;
        program[offset++] = arg0;
        program[offset++] = CodeWord(getString());
        return;
      case ARRAY_CREATE_DYNAMIC:
        gettoken();
        if (getTokenType() != Num) error("int expected for array_create_dynamic (elem_size)");
        arg0 = getNum();
        program[offset++] = type;
        program[offset++] = arg0;
        return;
      case ARRAY_GET: case ARRAY_SET: case ARRAY_SIZE:
        program[offset++] = type;
        return;
      case LOADADD: case CREATE:  case TAILCALL:
      case IRETURN_CONST: case PUSHFUNCNR: 
        gettoken();
        if (getTokenType() != Num) error("int expected 2");
        arg0 = getNum();
        gettoken();
        if (getTokenType() != Num) printf("int expected 3 but found %s\n",getIden());
        arg1 = getNum(); //printf("args = %d %d\n",  arg0,arg1);
        program[offset++] = type;
        program[offset++] = arg0;
        program[offset++] = arg1;
        return;
      case IFLTLV:
        gettoken();
        if (getTokenType() != Num) error("int expected 4");
        arg0 = getNum();
        gettoken();
        if (getTokenType() != Num) error("int expected 5");
        arg1 = getNum();
        gettoken();
        if (getTokenType() != Num) error("int expected 6");
        arg2 = getNum();
        program[offset++] = type;
        program[offset++] = arg0;
        program[offset++] = arg1;
        program[offset++] = arg2;
        return;
      case CCREATE:
        gettoken();
        if (getTokenType() != Num) error("int expected for ccreate size");
        arg0 = getNum();
        gettoken();
        if (getTokenType() != Num) error("int expected for ccreate mem_type");
        arg1 = getNum();
        gettoken();
        if (getTokenType() != Num) error("int expected for ccreate constr_aux");
        arg2 = getNum();
        program[offset++] = CCREATE;
        program[offset++] = arg0; // size
        program[offset++] = arg1; // mem_type
        program[offset++] = 0;    // type_id = 0 (legacy fallback)
        program[offset++] = arg2; // constr_aux
        return;
      case CCREATET_ALIAS:
        gettoken();
        if (getTokenType() != Num) error("int expected for ccreatet size");
        arg0 = getNum();
        gettoken();
        if (getTokenType() != Num) error("int expected for ccreatet mem_type");
        arg1 = getNum();
        gettoken();
        if (getTokenType() != Num) error("int expected for ccreatet type_id");
        arg2 = getNum();
        gettoken();
        if (getTokenType() != Num) error("int expected for ccreatet constr_aux");
        {
            int arg3 = getNum();
            program[offset++] = CCREATE;
            program[offset++] = arg0; // size
            program[offset++] = arg1; // mem_type
            program[offset++] = arg2; // type_id
            program[offset++] = arg3; // constr_aux
        }
        return;
      case ORD_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = Ord;
        return;
      case CHR_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = Chr;
        return;
      case FUNCADDR_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = FuncAddr;
        return;
      case FIELDISVALUE_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = FieldIsValue;
        return;
      case PACK_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = Pack;
        return;
      case PACKMAX_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = PackMax;
        return;
      case UNPACK_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = Unpack;
        return;
      case MARRNEW_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = MArrNew;
        return;
      case MARRREAD_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = MArrRead;
        return;
      case MARRWRITE_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = MArrWrite;
        return;
      case MARRSIZE_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = MArrSize;
        return;
      case STRCMP_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = StrCmp;
        return;
      case SETFIELD_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = SetField;
        return;
      case FORCE_ALIAS:
        program[offset++] = FORCE;
        return;
      case EVALAP_ALIAS:
        gettoken();
        if (getTokenType() != Num) error("int expected for evalap (number of arguments)");
        program[offset++] = EVALAP;
        program[offset++] = getNum();
        return;
      case PUSHCAF_ALIAS:
        gettoken();
        if (getTokenType() != Num) error("int expected for pushcaf (CAF slot)");
        program[offset++] = _AUX;
        program[offset++] = PushCaf;
        program[offset++] = getNum();
        return;
      case POP_ALIAS:
        program[offset++] = _AUX;
        program[offset++] = Pop;
        return;
      case SETCAF_ALIAS:
        gettoken();
        if (getTokenType() != Num) error("int expected for setcaf (CAF slot)");
        program[offset++] = _AUX;
        program[offset++] = SetCaf;
        program[offset++] = getNum();
        return;
      case JMPT:
        gettoken(); 
        if (getTokenType() != Num) error("int expected 7");
        arg0 = getNum(); //printf("in jmpt reading %ld args\n",arg0);
        program[offset++] = type;
        program[offset++] = arg0;
        for (int i = 0; i < arg0; i++) {
            gettoken();
            if (getTokenType() != Num) error("int expected 8");
            program[offset++] = getNum(); //printf("jmp %ld\n",getNum());
        }
        break;
      default: 
        if (type >= _AUX) { //printf("offset is %d\n",offset);
        	program[offset++] = _AUX;
        	type -= _AUX;
        	program[offset++] = type; //printf("aux type %ld\n",type);
         	switch (type) { // IsValue,GetType,NewArray,IsType,JMPTable,GetMeta,Apply,SetJMP,GoJMP,PopJMP
         		case IsValue: case GetMeta: case NewArray: case SysCall:
        			gettoken();
        			if (getTokenType() != Num) error("int expected 9");
        			arg0 = getNum();
        			program[offset++] = arg0;
        			break;
         		case IsType: case SetMeta:
        			gettoken();
        			if (getTokenType() != Num) error("int expected 10");
        			arg0 = getNum();
        			gettoken();
        			if (getTokenType() != Num) error("int expected 11");
        			arg1 = getNum();
        			program[offset++] = arg0;
        			program[offset++] = arg1;
        			break;
         		case SetJMP:
        			gettoken();
        			if (getTokenType() != Num) error("int expected 14");
        			arg0 = getNum();
        			gettoken();
        			if (getTokenType() != Num) error("int expected 15");
        			arg1 = getNum();
        			program[offset++] = arg0;
        			program[offset++] = arg1;
        			break;
         		case GoJMP: case PopJMP:
        			break;
         		case JMPTable:
					gettoken(); 
					if (getTokenType() != Num) error("int expected 12");
					arg0 = getNum(); 
					program[offset++] = arg0;
					for (int i = 0; i < arg0; i++) {
						gettoken();
						if (getTokenType() != Num) error("int expected 13");
						program[offset++] = getNum(); //printf("jmp %ld\n",getNum());
					}
        			break;
        	}
        }
    }
    return;
  }

    // A label (index into `labels`) as an operand, as the text gives it, to
    // what is in the loaded program. An unknown label is an error;
    // for a code address in a chunk (allowExternal) it becomes an open label
    // -(k+1), which the linker (laadformaat/link.cfp) fills in.
    static long labelToAddress(Parser* ps, long w, int externAllowed) {
      if (ps->lab(w) >= 0) return ps->lab(w);
      if (externAllowed && ps->allowExternal) return -(w + 1);
      fprintf(stderr, "unknown label: %ld\n", w);
      exit(1);
    }

    // Resolves the labels and strings of each instruction, per kind of operand
    // from the instruction table (vm/gen/operands.inc): `rel` becomes relative to
    // the start of the instruction, `code`/`func` an absolute address, `str` the
    // number of the string. Until 12 October 2026 a switch of its own per opcode, with
    // the lengths in it once more. An unknown label or an unknown opcode is
    // now an error with exit code 1 (formerly 0, or an endless loop).
    CodeWord* Parser::genCode(CodeWord* program, int progsize) {
      int i = 0, strcnt = 0;
      long maxPushCaf = -1;  // see the check at the end
      int setCafCount = 0;
      while (i < progsize) {
        long instr = program[i];
        if (instr == LAST) { i++; continue; }
        const JmvmOperands* ops;
        int pos;
        if (instr == _AUX) {
          long sub = program[i + 1];
          if (sub < 0 || sub >= JMVM_NUM_AUX) { fprintf(stderr, "genCode: unknown subcode %ld at %d\n", sub, i); exit(1); }
          ops = &jmvm_aux_operands[sub];
          pos = i + 2;
          if (sub == SetCaf) setCafCount++;
          if (sub == PushCaf && program[i + 2] > maxPushCaf) maxPushCaf = program[i + 2];
        } else {
          if (instr < 0 || instr >= JMVM_NUM_OPCODES) { fprintf(stderr, "genCode: unknown opcode %ld at %d\n", instr, i); exit(1); }
          ops = &jmvm_op_operands[instr];
          pos = i + 1;
        }
        long n = 0;
        for (int k = 0; k < ops->count; k++) {
          switch (ops->kind[k]) {
            case JS_REL:  program[pos] = labelToAddress(this, program[pos], 0) - i; pos++; break;
            case JS_CODE: case JS_FUNC: program[pos] = labelToAddress(this, program[pos], 1); pos++; break;
            case JS_STR:  strings[strcnt] = (char*) program[pos]; program[pos] = strcnt++; pos++; break;
            case JS_N:    n = program[pos]; pos++; break;
            case JS_RELN:
              for (long j = 0; j < n; j++, pos++) program[pos] = labelToAddress(this, program[pos], 0) - i;
              break;
            case JS_FLOAT: if (program[pos - 1] == ops->floatIf) pos++; break;
            default:      pos++;   // int, char, caf
          }
        }
        if (debug) {
          printf("%d\t%s", i, instr == _AUX ? jmvm_aux_names[program[i + 1]] : jmvm_op_names[instr]);
          for (int w = (instr == _AUX ? i + 2 : i + 1); w < pos; w++) printf(" %ld", program[w]);
          printf("\n");
        }
        i = pos;
      }
      for (int k = 0; k < num_functions; k++) {
          int lbl = function_table[k].label_idx;
          if (lab(lbl) >= 0) {
              function_table[k].label_idx = labels[lbl];
          }
      }
      // Since 7 October 2026 CAFs are in a table of their own, which the prologue
      // fills with `setcaf`. A .jmvm from before that has `pushcaf` without
      // `setcaf` and would read from an empty table: refuse loudly.
      if (maxPushCaf >= setCafCount) {
          fprintf(stderr, "this .jmvm uses pushcaf %ld but the prologue sets only %d CAF(s) with setcaf: compiled before the CAF table (7 October 2026)? Compile again.\n", maxPushCaf, setCafCount);
          exit(1);
      }
	  return program;
	}
	
void Parser::printCode(CodeWord* code, int length) {
    FILE* f = fopen("code.cpp","w");
    fprintf(f,"const char* stringtable[] = {\n\t ");
    for (int i=0;i<no_strings;i++) {
        if (i < no_strings -1) {writeFileString(f,strings[i]); fprintf(f,"\n\t,");}
        else  {writeFileString(f,strings[i]); }
    }
    fprintf(f,"\n};\n");
    fprintf(f,"long cprog[] = {");
    for (int i=0; i < length;i++) {
        if (i < length -1) fprintf(f,"%ld,",code[i]);
        else fprintf(f,"%ld};\n",code[i]);
    }
    fclose(f);
}

