#version 300 es
precision highp float;
uniform vec2 resolution;
uniform vec2 pointer;
uniform float time;
uniform float drag;
uniform float touch;
out vec4 color;

void main() {
  vec2 uv = gl_FragCoord.xy / resolution;
  uv.y = 1.0 - uv.y;
  float side = sign(uv.x - .5);
  float edge = min(uv.x, 1.0 - uv.x);
  float mobile = 1.0 - smoothstep(.65, 1.3, resolution.x / resolution.y);
  if(edge > .47 || uv.y < .10 || uv.y > .97){color=vec4(0.);return;}
  float phase = time * .43 + side * 1.38;
  vec2 d = uv - pointer;
  d.x *= resolution.x / resolution.y;
  float pressure = touch * exp(-dot(d,d)*8.0);
  float x = edge + .035*sin(phase) - drag*.085;
  float y = uv.y + pressure * (.09 + .24*d.y)
            + .12*(pointer.y-.5)*side + .075*(pointer.x-.5)
            + .04*sin(phase+edge*8.0);
  float arc = .51 + .13*sin(phase*.75+1.3) + .21*sin(7.5*x-1.0+side*.4);
  float fold = sin(10.0*x + phase*.6 + .5);
  float width = .20 + .095*cos(12.*x - phase);
  float z = (y-arc)/width;
  float bend = .55*fold + .20*cos(phase+z*2.0);
  float v = z+bend;
  float light = .5+.5*cos(3.2*v + phase);
  float ink = exp(-2.2*abs(v))*.69 + exp(-4.5*abs(z-.65))*.62;
  ink += .33*exp(-3.2*abs(z+.89+.38*fold));
  float line = v*25.0 + 1.8*sin(z*2.8+phase);
  float aa = max(fwidth(line),.001);
  float ribs = 1.0-smoothstep(.04,.04+aa,abs(fract(line)-.5));
  ink *= .63 + ribs*.5*(1.-smoothstep(.2,.48,aa));
  float dotScreen = sin(gl_FragCoord.x*1.72)*sin(gl_FragCoord.y*1.72);
  ink *= 1.0 + .22*dotScreen;
  vec3 pigment = mix(vec3(.06,.17,.97),vec3(.20,.69,1.),light*.72);
  float envelope = (1.-smoothstep(.04,.40+drag*.07,edge))
      *smoothstep(.10,.30,uv.y)*(1.-smoothstep(.78,.97,uv.y));
  float alpha = min(.94,ink*(1.15+pressure*.55+drag*.45))*envelope;
  float safeZone = smoothstep(.22,.37,uv.y)*(1.-smoothstep(.64,.8,uv.y));
  color = vec4(pigment,alpha*mix(1.,.12+.55*safeZone,mobile));
}
