return {
    name="coin, start and team selection probe",
    end_frame=4000,
    save_frame=3998,
    events={
        {frame=1050,control="coin1",value=1}, {frame=1054,control="coin1",value=0},
        {frame=1100,control="start1",value=1}, {frame=1104,control="start1",value=0},
        {frame=1250,control="button1",value=1}, {frame=1254,control="button1",value=0},
        {frame=1400,control="button1",value=1}, {frame=1404,control="button1",value=0},
        {frame=1600,control="button1",value=1}, {frame=1604,control="button1",value=0},
        {frame=2600,control="right",value=1}, {frame=2690,control="right",value=0},
        {frame=2800,control="button1",value=1}, {frame=2804,control="button1",value=0},
    },
    capture_ranges={{first=900,last=3900,step=150}},
}
