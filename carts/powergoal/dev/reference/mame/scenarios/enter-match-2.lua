return {
    name="repeated start after coin, then player movement",
    end_frame=4000,
    save_frame=3998,
    events={
        {frame=1050,control="coin1",value=1}, {frame=1054,control="coin1",value=0},
        {frame=1300,control="start1",value=1}, {frame=1310,control="start1",value=0},
        {frame=1600,control="start1",value=1}, {frame=1610,control="start1",value=0},
        {frame=1800,control="button1",value=1}, {frame=1810,control="button1",value=0},
        {frame=2100,control="button1",value=1}, {frame=2110,control="button1",value=0},
        {frame=2400,control="button1",value=1}, {frame=2410,control="button1",value=0},
        {frame=3100,control="right",value=1}, {frame=3190,control="right",value=0},
        {frame=3300,control="button1",value=1}, {frame=3310,control="button1",value=0},
    },
    capture_ranges={{first=900,last=3900,step=150}},
}
