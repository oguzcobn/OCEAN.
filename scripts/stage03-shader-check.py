#!/usr/bin/env python3
"""Stage 03 isolated GLSL ES3 compile/link & optical readback, using Linux Mesa EGL.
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
water='src/engine/WaterMaterial.ts'; atm='src/engine/AtmosphereSystem.ts'
sky=extract(atm,'SKY_EVALUATION_GLSL'); optics=extract('src/engine/WaterOpticsGLSL.ts','WATER_OPTICS_GLSL')
kelvin=extract(water,'KELVIN_WAKE_GLSL').replace('${MAX_WAKE_POINTS}','32')
def resolve(s):
    for key,value in [('KELVIN_WAKE_GLSL',kelvin),('SKY_EVALUATION_GLSL',sky),('WATER_OPTICS_GLSL',optics)]: s=s.replace('${'+key+'}',value)
    require('${' not in s, 'Unexpanded GLSL template'); return s
prefix='#version 300 es\nprecision highp float;\nprecision highp int;\n'
vert_prefix=prefix+'#define attribute in\n#define varying out\n#define texture2D texture\nin vec3 position;\nuniform mat4 modelMatrix, viewMatrix, projectionMatrix;\nuniform vec3 cameraPosition;\n'
frag_prefix=prefix+'#define varying in\n#define texture2D texture\nout vec4 fragOut;\n#define gl_FragColor fragOut\nuniform vec3 cameraPosition;\n'
def full_pair(v,f):
    # Explicitly omit Three's output chunks, not arbitrary shader logic.
    for tag in ['tonemapping_fragment','colorspace_fragment']: f=f.replace('#include <'+tag+'>','')
    require('#include' not in f,'Unresolved shader chunk'); return program(vert_prefix+resolve(v),frag_prefix+resolve(f))
try:
    for label,path,v,f in [('water ES3 compile/link',water,'WATER_VERT','WATER_FRAG'),('sky ES3 compile/link',atm,'SKY_DOME_VERT','SKY_DOME_FRAG')]:
        pr=full_pair(extract(path,v),extract(path,f)); delete_program(pr); results.append({'test':label,'ok':True})
    # Evaluate the actual GLSL optics on a 16-pixel pbuffer. Red = PASS, black = FAIL.
    checks=[
      ('Fresnel normal incidence', 'abs(dielectricFresnel(1.0,1.0,1.333)-0.0203732)<0.0001'),
      ('Fresnel grazing incidence', 'dielectricFresnel(0.0,1.0,1.333)>0.999'),
      ('Fresnel monotonic angle', 'dielectricFresnel(0.2,1.0,1.333)>dielectricFresnel(0.6,1.0,1.333) && dielectricFresnel(0.6,1.0,1.333)>dielectricFresnel(1.0,1.0,1.333)'),
      ('Fresnel input clamp', 'abs(dielectricFresnel(1.001,1.0,1.333)-dielectricFresnel(1.0,1.0,1.333))<1e-6'),
      ('underwater total internal reflection', 'dielectricFresnel(0.5,1.333,1.0)>0.999'),
      ('underwater transmission window', 'dielectricFresnel(0.9,1.333,1.0)<0.1'),
      ('GGX peak finite', 'oceanGgxLobe(1.0,1.0,1.0,0.0124)>0.0 && oceanGgxLobe(1.0,1.0,1.0,0.0124)<10000.0'),
      ('GGX blocked light', 'oceanDirectGlint(vec3(0,1,0),vec3(0,1,0),vec3(0,-1,0),0.1,1.333)==0.0'),
      ('GGX backside view', 'oceanDirectGlint(vec3(0,1,0),vec3(0,-1,0),vec3(0,1,0),0.1,1.333)==0.0'),
      ('GGX reciprocal mirrored angles', 'abs(oceanDirectGlint(vec3(0,1,0),vec3(0.6,0.8,0),vec3(-0.6,0.8,0),0.2,1.333)-oceanDirectGlint(vec3(0,1,0),vec3(-0.6,0.8,0),vec3(0.6,0.8,0),0.2,1.333))<1e-5'),
      ('GGX specular peak vs off-angle', 'oceanDirectGlint(vec3(0,1,0),vec3(0,1,0),vec3(0,1,0),0.1,1.333)>oceanDirectGlint(vec3(0,1,0),vec3(0,1,0),vec3(0.6,0.8,0),0.1,1.333)'),
      ('night sky finite', 'finiteSky(normalize(vec3(1,0.02,1)),normalize(vec3(1,-0.6,0)),0.2,0.0)'),
      ('sunset sky finite', 'finiteSky(normalize(vec3(1,0.1,0)),normalize(vec3(1,0.04,0)),0.4,0.0)'),
      ('overcast sky finite', 'finiteSky(normalize(vec3(1,0.8,0)),normalize(vec3(1,0.5,0)),1.0,1.0)'),
      ('zenith sky finite', 'finiteSky(vec3(0,1,0),vec3(0,1,0),0.0,0.0)'),
      ('horizon sky finite', 'finiteSky(vec3(1,0,0),normalize(vec3(1,-0.03,0)),0.4,0.0)')]
    v=prefix+'''void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0,1);}'''
    f=prefix+'out vec4 fragOut;\n'+optics+sky+'''\nbool finiteSky(vec3 d,vec3 sun,float clouds,float rain){vec3 s=computeAtmosphereSky(d,sun,normalize(vec3(-1,0.4,0)),clouds,0.2,rain,3.0,true);return !any(isnan(s))&&!any(isinf(s))&&all(greaterThanEqual(s,vec3(0)))&&all(lessThan(s,vec3(100)));}\nvoid main(){int i=int(gl_FragCoord.x); bool pass=false;\n'''
    for i,(_,expr) in enumerate(checks): f+=f'if(i=={i}) pass=({expr});\n'
    f+='fragOut=vec4(pass?1.0:0.0,0.0,0.0,1.0);}'
    pr=program(v,f); gl('glUseProgram',None,U)(pr); vao=U(); gl('glGenVertexArrays',None,I,C.POINTER(U))(1,C.byref(vao)); gl('glBindVertexArray',None,U)(vao); gl('glViewport',None,I,I,I,I)(0,0,16,1); gl('glDrawArrays',None,U,I,I)(4,0,3); data=(C.c_ubyte*64)(); gl('glReadPixels',None,I,I,I,I,U,U,P)(0,0,16,1,0x1908,0x1401,data)
    require(gl('glGetError',U)()==0,'GL readback error')
    for i,(name,_) in enumerate(checks): results.append({'test':name,'ok':data[i*4]==255})
    delete_program(pr); gl('glDeleteVertexArrays',None,I,C.POINTER(U))(1,C.byref(vao))
finally:
    e.eglMakeCurrent(d,None,None,None); e.eglDestroyContext(d,ctx); e.eglDestroySurface(d,surf); e.eglTerminate(d)
report={'version':'2.3.0-rc.1','renderer':renderer,'glVersion':version,'scope':'isolated ES3 shader compile/link; Three output chunks omitted; shader numerical readback; not scene/GPU benchmark','results':results,'passed':sum(x['ok'] for x in results),'total':len(results),'fpsVerified':False}
print(json.dumps(report,indent=2)); out=ROOT/'qa-results'/'stage03-shaders.json';out.parent.mkdir(exist_ok=True);out.write_text(json.dumps(report,indent=2)+'\n')
require(all(x['ok'] for x in results) and len(results)==18,'Shader regression test failed')
