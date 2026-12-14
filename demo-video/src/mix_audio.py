"""Mix VO + music + SFX to -15 LUFS. Offsets match storyboard timings."""
import subprocess, json, os, re

BASE = "/home/ssm-user/lintel-demo-work/Lintel-src/demo-video"
MUSIC = "/home/ssm-user/lintel-demo-work/music-candidates/free-uplifting.mp3"
DUR = 110.5
VO = [  # (file, delay_s)
    ("s1-hook.mp3", 0.6), ("s2-problem.mp3", 6.6), ("s3-statute.mp3", 20.1),
    ("s4-verdict.mp3", 37.6), ("s5-ledger.mp3", 59.6), ("s6-architecture.mp3", 78.1),
    ("s7-lockup.mp3", 103.7),
]
SFX = [  # (file, delay_s, gain)
    ("stamp.wav", 2.03, 0.9),     # S1 stamp lands lt 2.0 (+1 frame)
    ("click2.wav", 28.93, 0.5),   # S3 cursor click ~lt 9.4
    ("click.wav", 44.43, 0.5),    # S4 allowed lands lt 7.4
    ("stamp.wav", 48.23, 0.9),    # S4 stamp lt 11.2
    ("click.wav", 66.1, 0.45),    # S5 counters start
    ("click2.wav", 69.1, 0.4),    # S5 counters settle
]

inputs = ["-ss", "40", "-t", str(DUR), "-i", MUSIC]
labels = []
idx = 1
for f, d in VO:
    inputs += ["-i", f"{BASE}/audio/{f}"]
    labels.append(idx); idx += 1
sfx_labels = []
for f, d, g in SFX:
    inputs += ["-i", f"{BASE}/assets/sfx/{f}"]
    sfx_labels.append((idx, d, g)); idx += 1

fc = []
# VO bed
vochain = "".join(f"[{i}]adelay={int(d*1000)}|{int(d*1000)},apad=whole_dur={DUR}[vo{i}];" for i, (_, d) in zip(labels, VO))
fc.append(vochain)
fc.append("".join(f"[vo{i}]" for i in labels) + f"amix=inputs={len(labels)}:normalize=0:duration=longest[vo];")
# music: dip before final line (gaussian at t=103.2), fades, then sidechain duck by VO
fc.append("[0:a]aresample=48000,volume='1-0.88*exp(-pow(t-103.1,2)/0.10)':eval=frame,"
          f"afade=t=in:st=0:d=1.5,afade=t=out:st={DUR-2.5}:d=2.5[mus0];")
fc.append("[mus0][vo]sidechaincompress=threshold=0.04:ratio=6:attack=25:release=350:makeup=1[musd];")
# sfx bed
sx = "".join(f"[{i}]adelay={int(d*1000)}|{int(d*1000)},volume={g},apad=whole_dur={DUR}[sx{i}];" for i, d, g in sfx_labels)
fc.append(sx)
fc.append("".join(f"[sx{i}]" for i, _, _ in sfx_labels) + f"amix=inputs={len(sfx_labels)}:normalize=0:duration=longest[sfx];")
fc.append(f"[musd][vo][sfx]amix=inputs=3:normalize=0:duration=longest,alimiter=limit=0.85:level=false[pre]")

out_wav = "/home/ssm-user/lintel-demo-work/mix-pre.wav"
cmd = ["ffmpeg", "-nostdin", "-y"] + inputs + ["-filter_complex", "".join(fc), "-map", "[pre]",
       "-t", str(DUR), "-ar", "48000", "-ac", "2", out_wav]
r = subprocess.run(cmd, capture_output=True, text=True)
print("pass1 rc", r.returncode, r.stderr[-400:] if r.returncode else "")

# measure loudnorm
m = subprocess.run(["ffmpeg", "-nostdin", "-i", out_wav, "-af", "loudnorm=print_format=json", "-f", "null", "-"],
                   capture_output=True, text=True)
mm = re.search(r"\{\s*\"input_i\".*?\}", m.stderr, re.S)
meas = json.loads(mm.group(0))
print("measured I", meas["input_i"], "TP", meas["input_tp"])
final = f"{BASE}/audio/final-mix.wav"
af = (f"loudnorm=I=-15:TP=-1.0:LRA=7:measured_I={meas['input_i']}:measured_TP={meas['input_tp']}:"
      f"measured_LRA={meas['input_lra']}:measured_thresh={meas['input_thresh']}:offset={meas['target_offset']}:linear=true")
r2 = subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", out_wav, "-af", af, "-ar", "48000", final],
                    capture_output=True, text=True)
print("pass2 rc", r2.returncode, r2.stderr[-300:] if r2.returncode else "")
v = subprocess.run(["ffmpeg", "-nostdin", "-i", final, "-af", "loudnorm=print_format=json", "-f", "null", "-"],
                   capture_output=True, text=True)
mm2 = re.search(r"\{\s*\"input_i\".*?\}", v.stderr, re.S)
print("FINAL", mm2.group(0) if mm2 else "unmeasured")
