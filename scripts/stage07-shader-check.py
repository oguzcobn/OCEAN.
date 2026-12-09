#!/usr/bin/env python3
"""Stage 07 isolated GLSL ES3 weather compile/link, using Linux Mesa EGL.
No Three.js integration, scene screenshot or GPU performance claim.
Three's standard matrix/position declarations are supplied by this harness;
tone mapping and color-space chunks are omitted (not tested here).
Requires libEGL/Mesa; no external Python packages.
"""
import ctypes as C
import json, os, re, math
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault('EGL_PLATFORM', 'surfaceless')
os.environ.setdefault('LIBGL_ALWAYS_SOFTWARE', '1')
e = C.CDLL('libEGL.so.1'); P=C.c_void_p; I=C.c_int; U=C.c_uint
for n,r,a in [('eglGetDisplay',P,[P]),('eglInitialize',U,[P,C.POINTER(I),C.POINTER(I)]),('eglBindAPI',U,[U]),('eglChooseConfig',U,[P,C.POINTER(I),C.POINTER(P),I,C.POINTER(I)]),('eglCreatePbufferSurface',P,[P,P,C.POINTER(I)]),('eglCreateContext',P,[P,P,P,C.POINTER(I)]),('eglMakeCurrent',U,[P,P,P,P]),('eglGetProcAddress',P,[C.c_char_p]),('eglDestroySurface',U,[P,P]),('eglDestroyContext',U,[P,P]),('eglTerminate',U,[P])]:
    f=getattr(e,n); f.restype=r; f.argtypes=a

def arr(*args): return (I*len(args))(*args)
def gl(name,r,*args):
    ptr=e.eglGetProcAddress(name.encode())
    if not ptr: raise RuntimeError('Missing '+name)
    return C.CFUNCTYPE(r,*args)(ptr)
def require(x, msg):
    if not x: raise RuntimeError(msg)

d=e.eglGetDisplay(None); major=I(); minor=I()
require(e.eglInitialize(d,C.byref(major),C.byref(minor)), 'EGL init failed')
require(e.eglBindAPI(0x30A0),'GLES API bind failed')
cfg=P(); count=I()
require(e.eglChooseConfig(d,arr(0x3033,1,0x3040,0x40,0x3024,8,0x3023,8,0x3022,8,0x3021,8,0x3038),C.byref(cfg),1,C.byref(count)) and count.value, 'EGL config unavailable')
surf=e.eglCreatePbufferSurface(d,cfg,arr(0x3057,16,0x3056,1,0x3038))
ctx=e.eglCreateContext(d,cfg,None,arr(0x3098,3,0x3038))
require(surf and ctx and e.eglMakeCurrent(d,surf,surf,ctx), 'EGL context failed')
getstr=gl('glGetString',C.c_char_p,U)
renderer=getstr(0x1F01).decode(); version=getstr(0x1F02).decode()
create_shader=gl('glCreateShader',U,U); source=gl('glShaderSource',None,U,I,C.POINTER(C.c_char_p),C.POINTER(I)); compile_shader=gl('glCompileShader',None,U); shader_iv=gl('glGetShaderiv',None,U,U,C.POINTER(I)); shader_log=gl('glGetShaderInfoLog',None,U,I,C.POINTER(I),P); delete_shader=gl('glDeleteShader',None,U)
create_prog=gl('glCreateProgram',U); attach=gl('glAttachShader',None,U,U); link=gl('glLinkProgram',None,U); program_iv=gl('glGetProgramiv',None,U,U,C.POINTER(I)); program_log=gl('glGetProgramInfoLog',None,U,I,C.POINTER(I),P); delete_program=gl('glDeleteProgram',None,U)
results=[]
def make_shader(stage, code):
    sh=create_shader(stage); src=C.c_char_p(code.encode()); source(sh,1,C.byref(src),None); compile_shader(sh); status=I(); shader_iv(sh,0x8B81,C.byref(status))
    if not status.value:
        length=I(); shader_iv(sh,0x8B84,C.byref(length)); log=C.create_string_buffer(max(length.value,1)); shader_log(sh,len(log),None,log); delete_shader(sh); raise RuntimeError(log.value.decode())
    return sh

def program(v,f):
    vs=make_shader(0x8B31,v); fs=make_shader(0x8B30,f); pr=create_prog(); attach(pr,vs); attach(pr,fs); link(pr); delete_shader(vs); delete_shader(fs); status=I(); program_iv(pr,0x8B82,C.byref(status))
    if not status.value:
        length=I(); program_iv(pr,0x8B84,C.byref(length)); log=C.create_string_buffer(max(length.value,1)); program_log(pr,len(log),None,log); delete_program(pr); raise RuntimeError(log.value.decode())
    return pr

def extract(path, name):
    s=(ROOT/path).read_text(); m=re.search(r'\b'+re.escape(name)+r'\s*=\s*/\* glsl \*/\s*`(.*?)`\s*;',s,re.S)
    require(m, f'{name} not found'); return m[1]
prefix='#version 300 es\nprecision highp float;\nprecision highp int;\n'
vprefix=prefix+'#define attribute in\n#define varying out\nin vec3 position;\nin vec2 uv;\n'
fpre=prefix+'#define varying in\nout vec4 fragOut;\n#define gl_FragColor fragOut\n'
try:
    for name in ['RAIN','FOG']:
        v=extract('src/engine/ScreenSpaceWeatherSystem.ts','SCREEN_'+name+'_VERT')
        f=extract('src/engine/ScreenSpaceWeatherSystem.ts','SCREEN_'+name+'_FRAG')
        for tag in ['tonemapping_fragment','colorspace_fragment']: f=f.replace('#include <'+tag+'>','')
        require('#include' not in f,'Unresolved fragment chunk')
        pr=program(vprefix+v,fpre+f);delete_program(pr);results.append({'test':name+' ES3 compile/link','ok':True})
finally:
    e.eglMakeCurrent(d,None,None,None);e.eglDestroyContext(d,ctx);e.eglDestroySurface(d,surf);e.eglTerminate(d)
report={'version':'2.7.0-rc.1','renderer':renderer,'glVersion':version,'scope':'isolated ES3 weather shader compile/link, not Three.js integration or GPU performance','results':results,'passed':sum(x['ok'] for x in results),'total':len(results),'fpsVerified':False}
print(json.dumps(report,indent=2));out=ROOT/'qa-results'/'stage07-shaders.json';out.parent.mkdir(exist_ok=True);out.write_text(json.dumps(report,indent=2)+'\n')
require(len(results)==2 and all(x['ok'] for x in results),'weather shaders failed')
