#!/usr/bin/env python3
"""Run the local C reconstruction experiment and its original-sprite browser view."""
from __future__ import annotations
import argparse
import ctypes as C
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import threading

ROOT=Path(__file__).resolve().parents[1]
PHASES=('bewegen','trap voorbereiden','trap vrijgeven','uitzwaai','omkeren','nog niet aangesloten','bal opvangen')
MODES=('practice','keeper','open_goal','keeper_kick','team')
TEAM_PHASES=('AI','menselijke besturing','bal ontvangen','aftrap','keeper','nog niet aangesloten','luchtbalactie','grondduel','herstel na duel','sprongduel','corner','hoge-balactie','doelpunt en formatie','bewegende balactie','frontgerichte balactie','nabijheidsactie')
OUTCOMES=('playing','goal','saved','out','external')

class NativeDemo:
    def __init__(self,mode='practice'):
        subprocess.run(['make','-C',str(ROOT),'preview'],check=True)
        self.library=C.CDLL(str(ROOT/'build/native/libpowergoal_preview.so'))
        rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]
        capture=(ROOT/'captures/scenario-player-right-early-001/frame-002580-workram.bin').read_bytes()
        if len(rom)!=0x100000 or len(capture)!=0x20000:raise ValueError('Incomplete original program or capture')
        self.rom=(C.c_uint8*len(rom)).from_buffer_copy(rom)
        self.capture=(C.c_uint8*len(capture)).from_buffer_copy(capture)
        keeper_capture=(ROOT/'captures/keeper-native-setup-001/before-workram.bin').read_bytes()
        if len(keeper_capture)!=0x20000:raise ValueError('Incomplete original keeper capture')
        self.keeper_capture=(C.c_uint8*len(keeper_capture)).from_buffer_copy(keeper_capture)
        kick_capture=(ROOT/'captures/keeper-kick-001/before-workram.bin').read_bytes()
        if len(kick_capture)!=0x20000:raise ValueError('Incomplete original kick capture')
        self.kick_capture=(C.c_uint8*len(kick_capture)).from_buffer_copy(kick_capture)
        self.library.powergoal_demo_init.argtypes=[C.POINTER(C.c_uint8)]*4
        self.library.powergoal_demo_init.restype=None
        self.library.powergoal_demo_reset.argtypes=[C.c_uint];self.library.powergoal_demo_reset.restype=None
        self.library.powergoal_demo_advance.argtypes=[C.c_uint8,C.c_uint];self.library.powergoal_demo_advance.restype=None
        self.library.powergoal_demo_snapshot.argtypes=[C.POINTER(C.c_int32)];self.library.powergoal_demo_snapshot.restype=None
        self.library.powergoal_demo_sound_event.argtypes=[C.c_uint];self.library.powergoal_demo_sound_event.restype=C.c_uint16
        self.library.powergoal_demo_ram.argtypes=[];self.library.powergoal_demo_ram.restype=C.POINTER(C.c_uint8)
        self.library.powergoal_demo_flow_snapshot.argtypes=[C.POINTER(C.c_int32)];self.library.powergoal_demo_flow_snapshot.restype=None
        self.library.powergoal_demo_team_snapshot.argtypes=[C.POINTER(C.c_int32)];self.library.powergoal_demo_team_snapshot.restype=None
        self.library.powergoal_demo_shadow_snapshot.argtypes=[C.POINTER(C.c_int32)];self.library.powergoal_demo_shadow_snapshot.restype=None
        self.library.powergoal_demo_restart_snapshot.argtypes=[C.POINTER(C.c_int32)];self.library.powergoal_demo_restart_snapshot.restype=None
        self.library.powergoal_demo_goal_snapshot.argtypes=[C.POINTER(C.c_int32)];self.library.powergoal_demo_goal_snapshot.restype=None
        self.library.powergoal_demo_official_layers_snapshot.argtypes=[C.POINTER(C.c_int32)];self.library.powergoal_demo_official_layers_snapshot.restype=None
        self.library.powergoal_demo_camera_snapshot.argtypes=[C.POINTER(C.c_int32)];self.library.powergoal_demo_camera_snapshot.restype=None
        self.library.powergoal_demo_continue_goal.argtypes=[];self.library.powergoal_demo_continue_goal.restype=C.c_int
        self.library.powergoal_demo_init_palette.argtypes=[C.POINTER(C.c_uint8)];self.library.powergoal_demo_init_palette.restype=None
        self.library.powergoal_demo_video.argtypes=[];self.library.powergoal_demo_video.restype=C.POINTER(C.c_uint8)
        self.lock=threading.RLock()
        self.library.powergoal_demo_init(self.rom,self.capture,self.keeper_capture,self.kick_capture)
        palette=(ROOT/'captures/walk-controlled-001/frame-002580-palette.bin').read_bytes()
        if len(palette)!=0x8000:raise ValueError('Incomplete original palette capture')
        self.palette=(C.c_uint8*len(palette)).from_buffer_copy(palette)
        self.library.powergoal_demo_init_palette(self.palette)
        self.atlas=json.loads((ROOT/'build/pwrgoal/walk-animations/atlases/atlases.json').read_text())
        if 'ball' in self.atlas:self.atlas['ball']['file']=self.atlas['ball']['atlas']
        self.keeper_atlas=json.loads((ROOT/'build/pwrgoal/keeper-animations/atlases/atlases.json').read_text())
        self.match_atlas=json.loads((ROOT/'build/pwrgoal/match-animations/atlases/atlases.json').read_text())
        self.ai_atlas=json.loads((ROOT/'build/pwrgoal/ai-animations/atlases/atlases.json').read_text())
        self.mode=mode
        self.reset(mode)
        catalog=json.loads((ROOT/'build/pwrgoal/audio/audio-assets.json').read_text())
        self.audio={}
        for waveform in catalog['waveforms']:
            for sound_id in waveform['controlled_sound_ids']:
                self.audio.setdefault(str(sound_id),'/build/pwrgoal/audio/'+waveform['preview'])

    def snapshot(self):
        with self.lock:
            values=(C.c_int32*49)();self.library.powergoal_demo_snapshot(values)
            shadows=(C.c_int32*69)();self.library.powergoal_demo_shadow_snapshot(shadows)
            result={'tick':values[0],'shots':values[1],'phase':PHASES[values[2]],'phase_id':values[2],
                'external_entry':values[3],'graphic_id':values[4],
                'player':{'x':values[5],'y':values[6],'height':values[7],'speed':values[8],'angle':values[9]},
                'ball':{'x':values[10],'y':values[11],'height':values[12],'speed':values[13],'angle':values[14]},
                'possessed':bool(values[15]),'sound_events':[int(self.library.powergoal_demo_sound_event(i)) for i in range(values[16])],
                'packets_produced':values[17],'ball_distance':values[18],'ball_age':values[19],
                'render':{'x':values[20],'y':values[21]},
                'mode':MODES[values[22]],'outcome':OUTCOMES[values[23]],'external_component':values[24],
                'match_state':values[25],'score':[values[26],values[27]],'own_goal':bool(values[28]),
                'keeper':{'enabled':bool(values[29]),'x':values[30],'y':values[31],'height':values[32],
                    'state':values[33],'planner_mode':values[34],'entry':values[35],'possessed':bool(values[36]),
                    'graphic_id':values[37],'render_word':values[38],'overlay_id':values[39],
                    'shadow':{'graphic_id':shadows[0],'render_word':0,
                        'render':{'x':shadows[1],'y':shadows[2],'height':0}},
                    'render':{'x':values[41],'y':values[42],'height':values[47]}},
                'contacts':values[43],'receiving':bool(values[44]),'ball_flags':values[45],
                'outcome_ticks':values[46],'ball_task_stopped':bool(values[48]),
                'notice':f"Deze actie bereikt oorspronkelijke routine 0x{values[3]:x}, die nog niet is aangesloten. Gebruik Opnieuw beginnen." if values[3] else ''}
            keeper=result['keeper'];entry=keeper['entry']
            if keeper['state']==12:keeper['action']='terug naar doel'
            elif entry in (0x1eab0,0x1eac2,0x1ec00,0x1ec0e):keeper['action']='herstellen'
            elif entry in (0x1e9e8,0x1ea2a):keeper['action']='uitworp'
            elif entry in (0x1eb16,0x1eb5c):keeper['action']='uittrap'
            elif entry==0x1e878:keeper['action']='bal stuiten'
            elif entry in (0x1e364,0x1e384,0x1e3f6,0x1e40c,0x1e42a,0x1e48c,0x1e4a8,0x1e4c0,0x1e516) or (entry==0x1c1be and keeper['state']==13):keeper['action']='hoge bal naderen'
            elif entry in (0x1e520,0x1e5ac,0x1e5f6):keeper['action']='hoge bal opvangen'
            elif keeper['state']==13:keeper['action']='bal vasthouden'
            elif keeper['possessed']:keeper['action']='bal vangen'
            else:keeper['action']='positioneren'
            flow=(C.c_int32*24)();self.library.powergoal_demo_flow_snapshot(flow)
            result['flow']={'active':bool(flow[0]),'entry':flow[1],'wait_ticks':flow[2],
                'can_continue':bool(flow[3]),'skipped':bool(flow[4]),'kickoff_active':bool(flow[5]),
                'kickoffs_completed':flow[6],'kickoff_phase':flow[7],'kickoff_actor':flow[8],
                'announcement_active':bool(flow[9]),'fade_active':bool(flow[10]),
                'external_presentation_events':flow[11],'video_jobs':flow[22],'queued_actor_callbacks':flow[23]}
            result['ball']['owner_address']=flow[21]
            result['teammates']=[{'address':0x412ec8+i*0x100,'graphic_id':flow[13+i*4],
                'render_word':flow[14+i*4],'height':0,'render':{'x':flow[15+i*4],'y':flow[16+i*4]}}
                for i in range(2)] if flow[12] else []
            roster=(C.c_int32*404)();self.library.powergoal_demo_team_snapshot(roster)
            result['team']={'enabled':bool(roster[0]),'kickoff_active':bool(roster[1]),
                'kickoffs_completed':roster[2],'selected_address':roster[3],
                'selected_slot':roster[4],'external_actor':roster[5],
                'selection_changes':roster[6],'actor_count':roster[7]}
            goal=(C.c_int32*208)();self.library.powergoal_demo_goal_snapshot(goal)
            result['goal']={'active':bool(goal[0]),'started':goal[1],
                'last_goal_tick':goal[2],'scorer':goal[3],'active_actors':goal[4],
                'pending_actor_callbacks':goal[5],'arrivals':goal[6],
                'required_arrivals':goal[7],'result_word':goal[8],
                'active_workers':goal[9],'pending_presentation_tasks':goal[10],
                'accepted_actor_callbacks':goal[11],
                'camera_wait':bool(goal[24]),
                'result_tasks':{'entries':[goal[25],goal[26]],
                    'wait_ticks':[goal[27],goal[28]],'completed_queue_jobs':goal[29],
                    'accepted_callbacks':goal[30],'active_mask':goal[31]}}
            official_layers=(C.c_int32*8)();self.library.powergoal_demo_official_layers_snapshot(official_layers)
            result['official']={'enabled':bool(goal[12] and goal[22]),'entry':goal[13],
                'wait_ticks':goal[14],'graphic_id':goal[15],'render_word':goal[16],
                'render':{'x':goal[17],'y':goal[18],'height':goal[19]},
                'callback_entry':goal[20],'pending_callback':goal[21],
                'draws':goal[22],'formation_arrivals':goal[23],
                'overlay_id':official_layers[0],'overlay_word':official_layers[1],
                'overlay_dx':official_layers[2],'overlay_dy':official_layers[3],
                'shadow':{'graphic_id':official_layers[4],'render_word':0,
                    'render':{'x':official_layers[5],'y':official_layers[6],'height':0}}}
            camera=(C.c_int32*32)();self.library.powergoal_demo_camera_snapshot(camera)
            result['camera']={'active':bool(camera[0]),'started_tick':camera[1],
                'updates':camera[2],'actor':camera[3],'context':camera[4],
                'position':[camera[5],camera[6]],'angle':camera[7],'height':camera[8],
                'target_angle':camera[9],'target_height':camera[10],'focal':camera[28],
                'command':camera[11],'target_actor':camera[12],
                'settle_active':bool(camera[13]),'settle_remaining':camera[14],
                'settle_starts':camera[15],'settle_completions':camera[16],
                'background_requests':camera[17],'tile_strip_requests':camera[18],
                'detail_level':camera[19],'row_table_refresh':camera[20],
                'settle_flag':camera[21],'projection_state':{
                    'y':camera[22],'angle':camera[23],'focal':camera[24],'height':camera[25]},
                'projection_offsets':list(camera[26:28])}
            restart=(C.c_int32*212)();self.library.powergoal_demo_restart_snapshot(restart)
            result['restart']={'active':bool(restart[0]),'match_active':bool(restart[1]),
                'match_entry':restart[2],'match_wait':restart[3],
                'actor':restart[4],'actor_entry':restart[5],'actor_wait':restart[6],
                'started':restart[7],'corners_completed':restart[8],'kind':restart[9],
                'last_out_tick':restart[10],'official_callbacks_requested':restart[11],
                'official_callbacks_accepted':restart[12],'actor_callbacks_accepted':restart[13],
                'active_workers':restart[14],'aim_ready':not bool(restart[16]),
                'aim_radius':restart[17],'timer_word':restart[18],'pending_actor_callbacks':restart[19],
                'indicators':[{'graphic_id':restart[20+i*4],'render_word':restart[21+i*4],
                    'x':restart[22+i*4],'y':restart[23+i*4],'height':0} for i in range(restart[15])]}
            result['roster']=[]
            for index in range(roster[7]):
                row=roster[8+index*18:8+(index+1)*18]
                result['roster'].append({'address':row[0],'side':row[1],'number':row[2],
                    'graphic_id':row[3],'render_word':row[4],
                    'x':row[5],'y':row[6],'height':row[7],
                    'render':{'x':row[8],'y':row[9],'height':row[10]},
                    'overlay_id':row[11],'overlay_word':row[12],
                    'overlay_dx':row[13],'overlay_dy':row[14],
                    'overlay_render':{'x':row[8],'y':row[9],
                        'height':row[10]},
                    'shadow':{'graphic_id':shadows[3+index*3],'render_word':0,
                        'render':{'x':shadows[4+index*3],'y':shadows[5+index*3],'height':0}},
                    'phase_id':row[15],'phase':TEAM_PHASES[row[15]],
                    'controller_index':row[16],'human_flag':bool(row[17]),
                    'goal_entry':goal[33+index*8],'goal_variant':goal[34+index*8],
                    'goal_wait':goal[36+index*8],'task_stopped':bool(goal[37+index*8]),
                    'selected':row[0]==roster[3]})
            if not roster[0] and not self.has_graphic(values[4],6):
                result['notice']=f"Origineel graphic-ID 0x{values[4]:x} ontbreekt nog in deze preview."
            for actor in result['teammates']:
                if str(actor['graphic_id']) not in self.match_atlas['render_variants'].get(str(actor['render_word']),{}).get('graphics',{}):
                    result['notice']=f"Origineel aftrap-/ontvangstbeeld 0x{actor['graphic_id']:x} ontbreekt nog in deze preview."
            for actor in result['roster']:
                for ident,word in ((actor['graphic_id'],actor['render_word']),(actor['overlay_id'],actor['overlay_word']),(actor['shadow']['graphic_id'],0)):
                    if ident>=0 and not self.has_graphic(ident,word):
                        result['notice']=f"Origineel beeld 0x{ident:x}, renderwoord 0x{word:x}, actor 0x{actor['address']:x} ontbreekt nog in deze preview."
            for indicator in result['restart']['indicators']:
                if not self.has_graphic(indicator['graphic_id'],indicator['render_word']):
                    result['notice']=f"Origineel richtbeeld 0x{indicator['graphic_id']:x} ontbreekt nog in deze preview."
            official=result['official']
            if official['enabled']:
                for ident,word in ((official['graphic_id'],official['render_word']),
                                   (official['overlay_id'],official['overlay_word']),
                                   (official['shadow']['graphic_id'],0)):
                    if ident>=0 and not self.has_graphic(ident,word):
                        result['notice']=f"Origineel scheidsrechterbeeld 0x{ident:x} ontbreekt nog in deze preview."
            return result

    def has_graphic(self,ident,word):
        if word==6 and str(ident) in self.atlas['graphics']:return True
        return any(str(ident) in atlas['render_variants'].get(str(word),{}).get('graphics',{})
                   for atlas in (self.keeper_atlas,self.match_atlas,self.ai_atlas))

    def step(self,frames,controls):
        if type(frames) is not int or not 1<=frames<=8:raise ValueError('frames must be an integer from 1 through 8')
        if not isinstance(controls,dict) or any(type(v) is not bool for v in controls.values()):raise ValueError('controls must contain booleans')
        held=sum(bit for key,bit in (('up',1),('down',2),('left',4),('right',8),('kick',16)) if controls.get(key,False))
        with self.lock:
            self.library.powergoal_demo_advance(held,frames)
            return self.snapshot()

    def reset(self,mode=None):
        if mode is not None and mode not in MODES:raise ValueError('Unknown practice mode')
        with self.lock:
            if mode is not None:self.mode=mode
            self.library.powergoal_demo_reset(MODES.index(self.mode));return self.snapshot()

    def ram(self):
        with self.lock:return C.string_at(self.library.powergoal_demo_ram(),0x20000)

    def video(self):
        with self.lock:return C.string_at(self.library.powergoal_demo_video(),0x300000)

    def continue_goal(self):
        with self.lock:
            if not self.library.powergoal_demo_continue_goal():raise ValueError('The original goal skip callback is not available')
            return self.snapshot()

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,demo,**kwargs):
        self.demo=demo
        super().__init__(*args,directory=str(ROOT),**kwargs)

    def send_json(self,value,status=200):
        data=json.dumps(value,separators=(',',':')).encode()
        self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(data)

    def do_GET(self):
        if self.path=='/api/config':
            self.send_json({'atlas':self.demo.atlas,'asset_base':'/build/pwrgoal/walk-animations/atlases/','keeper_atlas':self.demo.keeper_atlas,'keeper_asset_base':'/build/pwrgoal/keeper-animations/atlases/','match_atlas':self.demo.match_atlas,'match_asset_base':'/build/pwrgoal/match-animations/atlases/','ai_atlas':self.demo.ai_atlas,'ai_asset_base':'/build/pwrgoal/ai-animations/atlases/','audio':self.demo.audio,'state':self.demo.snapshot()})
        elif self.path=='/api/state':self.send_json(self.demo.snapshot())
        else:
            if self.path in ('/','/index.html'):self.path='/preview/index.html'
            super().do_GET()

    def do_POST(self):
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=4096:raise ValueError('Invalid request length')
            request=json.loads(self.rfile.read(size))
            if not isinstance(request,dict):raise ValueError('Request must be a JSON object')
            if self.path=='/api/reset':result=self.demo.reset(request.get('mode'))
            elif self.path=='/api/continue':result=self.demo.continue_goal()
            elif self.path=='/api/step':result=self.demo.step(request.get('frames'),request.get('controls',{}))
            else:self.send_error(404);return
            self.send_json(result)
        except (ValueError,TypeError,json.JSONDecodeError) as error:self.send_json({'error':str(error)},400)

    def log_message(self,format,*args):
        if self.path not in ('/api/step','/api/state'):super().log_message(format,*args)

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--port',type=int,default=8765);parser.add_argument('--mode',choices=MODES,default='keeper');a=parser.parse_args()
    demo=NativeDemo(a.mode);server=ThreadingHTTPServer(('127.0.0.1',a.port),partial(Handler,demo=demo))
    print(f'Power Goal native preview: http://127.0.0.1:{server.server_port}',flush=True)
    print('Arrow keys/WASD: movement. Hold and release Space: ground kick. R: reset. Ctrl+C: stop.',flush=True)
    try:server.serve_forever()
    except KeyboardInterrupt:pass
    finally:server.server_close()
if __name__=='__main__':main()
